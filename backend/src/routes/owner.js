// Signed-in member area: my reviews, claimed listings (owner dashboard), claims and payments.
import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { db } from '../db.js';
import { config } from '../config.js';
import { PLANS, PROFILE_TYPES } from '../catalog.js';
import { HttpError, requireUser, canManageProfile, audit } from '../services/auth.js';
import { getProfile, saveProfile, saveHours } from '../services/profiles.js';
import { planPrices, getSetting } from '../services/settings.js';
import { activateClaim } from '../services/claims.js';
import { createOrder, captureOrder, paypalConfigured } from '../services/paypal.js';
import { sendMail } from '../services/mail.js';
import { draftBiography } from '../ai/groq.js';

const r = Router();
r.use(requireUser);
export const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 4 * 1024 * 1024, files: 10 } });

async function mustManage(req, id) {
  if (!(await canManageProfile(req.user, id))) throw new HttpError(403, 'You do not manage this listing.');
}

r.get('/reviews', async (req, res) => {
  res.json({ items: await db.many(
    `SELECT r.id, r.overall, r.comment, r.created_at, r.is_hld, p.id AS profile_id, p.name, p.type
       FROM ratings r JOIN profiles p ON p.id=r.profile_id WHERE r.user_id=$1 AND NOT r.is_del ORDER BY r.created_at DESC`, [req.user.id]) });
});

r.get('/listings', async (req, res) => {
  const rows = await db.many(
    `SELECT p.id, p.type, p.name, p.suburb, p.state, p.plan, p.claim_expires_at, p.rating_avg, p.rating_count, p.is_pub, p.is_hld,
            (SELECT count(*)::int FROM profile_visits v WHERE v.profile_id=p.id AND v.created_at > now() - interval '30 days') AS visits_30d,
            (SELECT count(*)::int FROM quotes q WHERE q.profile_id=p.id AND q.status='new') AS new_quotes
       FROM profiles p WHERE p.claimed_by=$1 AND NOT p.is_del ORDER BY p.name`, [req.user.id]);
  const claims = await db.many(
    `SELECT c.id, c.plan, c.status, c.created_at, c.expires_at, p.id AS profile_id, p.name, p.type
       FROM claims c JOIN profiles p ON p.id=c.profile_id WHERE c.user_id=$1 ORDER BY c.id DESC LIMIT 50`, [req.user.id]);
  const suggested = await db.many(`SELECT id, type, name, is_pub, created_at FROM profiles WHERE created_by=$1 AND NOT is_del AND claimed_by IS DISTINCT FROM $1 ORDER BY id DESC LIMIT 50`, [req.user.id]);
  res.json({ items: rows, claims, suggested });
});

r.get('/listings/:id', async (req, res) => {
  const id = Number(req.params.id);
  await mustManage(req, id);
  res.json(await getProfile(id, { includePrivate: true, includeHidden: true }));
});

r.put('/listings/:id', async (req, res) => {
  const id = Number(req.params.id);
  await mustManage(req, id);
  const p = await db.one('SELECT type, plan FROM profiles WHERE id=$1', [id]);
  const input = { ...req.body };
  if (req.user.role !== 'admin' && !['standard', 'premium'].includes(p.plan)) {
    delete input.call_for_action_title; delete input.call_for_action_url; // paid feature
  }
  await saveProfile({ id, type: p.type, input, userId: req.user.id });
  await audit(req.user.id, 'listing.edit', `profile:${id}`);
  res.json(await getProfile(id, { includePrivate: true, includeHidden: true }));
});

r.put('/listings/:id/hours', async (req, res) => {
  const id = Number(req.params.id);
  await mustManage(req, id);
  await saveHours(id, Array.isArray(req.body.hours) ? req.body.hours : []);
  res.json({ ok: true });
});

r.post('/listings/:id/images', upload.array('files', 10), async (req, res) => {
  const id = Number(req.params.id);
  await mustManage(req, id);
  const p = await db.one('SELECT plan FROM profiles WHERE id=$1', [id]);
  const asPhoto = req.body.photo === 'true';
  if (!asPhoto && req.user.role !== 'admin' && !['standard', 'premium'].includes(p.plan)) throw new HttpError(402, 'The photo gallery is part of the Standard and Premium plans.');
  const out = [];
  for (const f of req.files || []) {
    if (!/^image\/(png|jpe?g|webp|gif)$/.test(f.mimetype)) throw new HttpError(400, `${f.originalname} is not a PNG, JPEG, WebP or GIF image.`);
    if (asPhoto) await db.query('DELETE FROM profile_images WHERE profile_id=$1 AND is_photo', [id]);
    const img = await db.one(
      'INSERT INTO profile_images(profile_id, filename, mime, size, data, is_photo, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id',
      [id, f.originalname.slice(0, 200), f.mimetype, f.size, f.buffer, asPhoto, req.user.id],
    );
    if (asPhoto) await db.query('UPDATE profiles SET photo_url=$2 WHERE id=$1', [id, `/api/v1/images/${img.id}`]);
    out.push({ id: img.id, url: `/api/v1/images/${img.id}` });
  }
  res.status(201).json({ items: out });
});

r.delete('/listings/:id/images/:imageId', async (req, res) => {
  const id = Number(req.params.id);
  await mustManage(req, id);
  const img = await db.one('DELETE FROM profile_images WHERE id=$1 AND profile_id=$2 RETURNING is_photo', [Number(req.params.imageId), id]);
  if (img?.is_photo) await db.query('UPDATE profiles SET photo_url=NULL WHERE id=$1', [id]);
  res.json({ ok: true });
});

r.get('/listings/:id/ratings', async (req, res) => {
  const id = Number(req.params.id);
  await mustManage(req, id);
  res.json({ items: await db.many(
    `SELECT r.id, r.scores, r.overall, r.comment, r.created_at, r.is_hld, r.likes, r.dislikes, u.name AS author,
            COALESCE((SELECT json_agg(json_build_object('id',x.id,'message',x.message,'is_public',x.is_public,'created_at',x.created_at) ORDER BY x.id) FROM rating_replies x WHERE x.rating_id=r.id), '[]'::json) AS replies
       FROM ratings r JOIN users u ON u.id=r.user_id WHERE r.profile_id=$1 AND NOT r.is_del ORDER BY r.created_at DESC`, [id]) });
});

// Reply to a reviewer: public reply under the review and/or a private email to the reviewer.
r.post('/ratings/:ratingId/replies', async (req, res) => {
  const rating = await db.one(`SELECT r.*, u.email, u.name, p.name AS profile_name FROM ratings r JOIN users u ON u.id=r.user_id JOIN profiles p ON p.id=r.profile_id WHERE r.id=$1`, [Number(req.params.ratingId)]);
  if (!rating) throw new HttpError(404, 'Review not found.');
  await mustManage(req, rating.profile_id);
  const b = z.object({ message: z.string().trim().min(2).max(4000), subject: z.string().max(200).optional(), is_public: z.boolean().default(true), email: z.boolean().default(false) }).parse(req.body);
  let emailed = false;
  if (b.email) {
    const site = await getSetting('site.name');
    const out = await sendMail({ to: rating.email, subject: b.subject || `${rating.profile_name} replied to your review on ${site}`, text: `Hello ${rating.name},\n\n${b.message}\n\n${rating.profile_name}, via ${site}` });
    emailed = out.delivered;
  }
  const row = await db.one(
    'INSERT INTO rating_replies(rating_id, profile_id, from_user_id, subject, message, is_public, emailed) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *',
    [rating.id, rating.profile_id, req.user.id, b.subject || null, b.message, b.is_public, emailed],
  );
  res.status(201).json(row);
});

r.get('/listings/:id/quotes', async (req, res) => {
  const id = Number(req.params.id);
  await mustManage(req, id);
  res.json({ items: await db.many('SELECT * FROM quotes WHERE profile_id=$1 ORDER BY id DESC LIMIT 200', [id]) });
});
r.post('/quotes/:quoteId/reply', async (req, res) => {
  const q = await db.one('SELECT * FROM quotes WHERE id=$1', [Number(req.params.quoteId)]);
  if (!q) throw new HttpError(404, 'Quote request not found.');
  await mustManage(req, q.profile_id);
  const { message } = z.object({ message: z.string().trim().min(2).max(6000) }).parse(req.body);
  const p = await db.one('SELECT name, email FROM profiles WHERE id=$1', [q.profile_id]);
  await sendMail({ to: q.email, replyTo: p.email || undefined, subject: `Your quote from ${p.name}`, text: message });
  await db.query(`UPDATE quotes SET status='replied', reply=$2 WHERE id=$1`, [q.id, message]);
  res.json({ ok: true });
});

r.get('/listings/:id/visits', async (req, res) => {
  const id = Number(req.params.id);
  await mustManage(req, id);
  const days = await db.many(
    `SELECT to_char(date_trunc('day', created_at), 'YYYY-MM-DD') AS day, count(*)::int AS n FROM profile_visits
      WHERE profile_id=$1 AND created_at > now() - interval '30 days' GROUP BY 1 ORDER BY 1`, [id]);
  const total = await db.one('SELECT count(*)::int AS n FROM profile_visits WHERE profile_id=$1', [id]);
  res.json({ days, total: total.n });
});

r.post('/listings/:id/ai-bio', async (req, res) => {
  const id = Number(req.params.id);
  await mustManage(req, id);
  const p = await getProfile(id, { includePrivate: false, includeHidden: true });
  const facts = [
    `Name: ${p.name}`, p.specialty && `Specialty: ${p.specialty}`, p.primary_practice && `Practice: ${p.primary_practice}`,
    p.address && `Location: ${p.address}`, p.other_specialties.length && `Other specialties: ${p.other_specialties.map((s) => s.name).join(', ')}`,
    ...Object.entries(p.details)
      .filter(([, v]) => (typeof v === 'string' ? v.trim() : typeof v === 'number' || v === true || (Array.isArray(v) && v.length && typeof v[0] === 'string')))
      .map(([k, v]) => `${k.replace(/_/g, ' ')}: ${Array.isArray(v) ? v.join(', ') : v === true ? 'yes' : v}`),
    req.body?.notes && `Notes from the owner: ${String(req.body.notes).slice(0, 1500)}`,
  ].filter(Boolean).join('\n');
  res.json({ text: await draftBiography({ typeLabel: PROFILE_TYPES[p.type].label, facts }) });
});

// ---------- Claims and payments ----------

r.post('/claims', async (req, res) => {
  const b = z.object({ profile_id: z.coerce.number().int(), plan: z.enum(['basic', 'standard', 'premium']), note: z.string().max(2000).optional(), renewal: z.boolean().optional() }).parse(req.body);
  const p = await db.one('SELECT id, name, claimed_by FROM profiles WHERE id=$1 AND NOT is_del', [b.profile_id]);
  if (!p) throw new HttpError(404, 'Listing not found.');
  if (p.claimed_by && p.claimed_by !== req.user.id) throw new HttpError(409, 'This listing has already been claimed. Contact us if you believe this is wrong.');
  if (b.renewal && p.claimed_by !== req.user.id) throw new HttpError(400, 'Only the current owner can renew this listing.');
  if (!req.user.email_verified && req.user.role !== 'admin') throw new HttpError(400, 'Please confirm your email address first (My account).');
  const claim = await db.one('INSERT INTO claims(profile_id, user_id, plan, note, is_renewal) VALUES ($1,$2,$3,$4,$5) RETURNING *', [p.id, req.user.id, b.plan, b.note || null, !!b.renewal]);
  await audit(req.user.id, b.renewal ? 'claim.renew' : 'claim.start', `profile:${p.id}`, { plan: b.plan, claim: claim.id });
  const price = (await planPrices())[b.plan];
  if (price <= 0) {
    // Basic is free: approved by an administrator (or automatically when that setting is on).
    if ((await getSetting('claims.auto_approve')) === 'true' || b.renewal) {
      await activateClaim(claim.id, { renewal: !!b.renewal });
      return res.status(201).json({ claim: { ...claim, status: 'active' } });
    }
    return res.status(201).json({ claim, awaitingApproval: true });
  }
  res.status(201).json({ claim, payment: { amount: price, currency: await getSetting('site.currency') } });
});

r.post('/claims/:id/pay', async (req, res) => {
  const claim = await db.one('SELECT c.*, p.name FROM claims c JOIN profiles p ON p.id=c.profile_id WHERE c.id=$1 AND c.user_id=$2', [Number(req.params.id), req.user.id]);
  if (!claim) throw new HttpError(404, 'Claim not found.');
  if (claim.status !== 'pending') throw new HttpError(400, 'This claim does not need a payment.');
  const amount = (await planPrices())[claim.plan];
  const currency = await getSetting('site.currency');
  const renewal = claim.is_renewal;
  const pp = await paypalConfigured();
  if (!pp.configured) {
    if (config.hosted) throw new HttpError(503, 'Online payments are not set up yet. Please try again later.');
    // Local evaluation only: record a simulated payment so the full flow can be tried.
    await db.query(`INSERT INTO payments(claim_id, user_id, profile_id, kind, plan, amount, currency, gateway, status) VALUES ($1,$2,$3,$4,$5,$6,$7,'simulated','completed')`,
      [claim.id, req.user.id, claim.profile_id, renewal ? 'renewal' : 'claim', claim.plan, amount, currency]);
    await activateClaim(claim.id, { renewal });
    return res.json({ simulated: true, status: 'active' });
  }
  const base = config.hosted ? config.frontendOrigin : `${req.protocol}://${req.get('host')}`;
  const pay = await db.one(`INSERT INTO payments(claim_id, user_id, profile_id, kind, plan, amount, currency, gateway) VALUES ($1,$2,$3,$4,$5,$6,$7,'paypal') RETURNING id`,
    [claim.id, req.user.id, claim.profile_id, renewal ? 'renewal' : 'claim', claim.plan, amount, currency]);
  const order = await createOrder({
    amount, currency, reference: `claim-${claim.id}`, description: `${PLANS[claim.plan].label} plan for ${claim.name}`.slice(0, 120),
    returnUrl: `${base}/payment/return?payment=${pay.id}`, cancelUrl: `${base}/payment/cancel?payment=${pay.id}`,
  });
  await db.query('UPDATE payments SET gateway_ref=$2, status=$3 WHERE id=$1', [pay.id, order.id, 'approval_pending']);
  res.json({ approveUrl: order.approveUrl, paymentId: pay.id });
});

r.post('/payments/:id/capture', async (req, res) => {
  const pay = await db.one('SELECT * FROM payments WHERE id=$1 AND user_id=$2', [Number(req.params.id), req.user.id]);
  if (!pay) throw new HttpError(404, 'Payment not found.');
  if (pay.status === 'completed') return res.json({ status: 'active' });
  const token = String(req.body?.token || pay.gateway_ref || '');
  if (token !== pay.gateway_ref) throw new HttpError(400, 'Payment reference does not match.');
  const out = await captureOrder(pay.gateway_ref);
  await db.query('UPDATE payments SET status=$2, details=$3, error=$4, updated_at=now() WHERE id=$1',
    [pay.id, out.ok ? 'completed' : 'failed', JSON.stringify({ status: out.status, id: out.body?.id }), out.ok ? null : JSON.stringify(out.body?.details || out.body?.message || out.status).slice(0, 500)]);
  if (!out.ok) throw new HttpError(402, `The payment was not completed (${out.status}).`);
  await activateClaim(pay.claim_id, { renewal: pay.kind === 'renewal' });
  const site = await getSetting('site.name');
  sendMail({ to: req.user.email, subject: `${site}: payment received`, text: `Thank you. Your ${PLANS[pay.plan].label} plan is active.\nAmount: ${pay.currency} ${pay.amount}\nReference: ${pay.gateway_ref}` }).catch(() => {});
  res.json({ status: 'active' });
});

r.post('/payments/:id/cancel', async (req, res) => {
  await db.query(`UPDATE payments SET status='cancelled', updated_at=now() WHERE id=$1 AND user_id=$2 AND status <> 'completed'`, [Number(req.params.id), req.user.id]);
  res.json({ ok: true });
});

export default r;
