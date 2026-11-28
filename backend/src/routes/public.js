import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { db } from '../db.js';
import { publicMeta, PLANS, PROFILE_TYPES, TYPE_KEYS, ratingCategories } from '../catalog.js';
import { HttpError, requireUser, canManageProfile, audit } from '../services/auth.js';
import { searchProfiles, getProfile, locationSuggestions, nameSuggestions, recomputeRatings, saveProfile } from '../services/profiles.js';
import { getSetting, planPrices } from '../services/settings.js';
import { sendMail } from '../services/mail.js';
import { aiStatus } from '../ai/groq.js';
import { paypalConfigured } from '../services/paypal.js';
import { AU_STATES, COUNTRIES, suburbs, nearest } from '../services/places.js';

const r = Router();
const writeLimiter = rateLimit({ windowMs: 10 * 60_000, limit: 40, standardHeaders: true, legacyHeaders: false });

r.get('/meta', async (_req, res) => {
  const [specialties, conditions, lookups, prices, ai, paypal, site] = await Promise.all([
    db.many('SELECT id, name, plural, group_types FROM specialties WHERE NOT is_del AND is_pub ORDER BY sort, name'),
    db.many('SELECT id, name, kind, group_types FROM conditions WHERE NOT is_del AND is_pub ORDER BY kind, name'),
    db.many('SELECT group_key, value, label FROM lookups WHERE NOT is_del AND is_pub ORDER BY group_key, sort, label'),
    planPrices(),
    aiStatus(),
    paypalConfigured(),
    Promise.all(['site.name', 'site.tagline', 'site.currency', 'maps.tile_url', 'site.support_email'].map(getSetting)),
  ]);
  const grouped = {};
  for (const l of lookups) (grouped[l.group_key] ||= []).push({ value: l.value, label: l.label });
  res.json({
    ...publicMeta(),
    specialties, conditions, lookups: grouped,
    plans: Object.fromEntries(Object.entries(PLANS).map(([k, v]) => [k, { ...v, price: prices[k] }])),
    ai: { available: ai.configured && ai.enabled },
    payments: { paypal: paypal.configured, mode: paypal.mode },
    site: { name: site[0], tagline: site[1], currency: site[2], tileUrl: site[3], supportEmail: site[4] },
  });
});

r.get('/places/countries', async (_req, res) => {
  const used = await db.many(`SELECT DISTINCT country FROM profiles WHERE NOT is_del AND is_pub AND country IS NOT NULL AND country <> ''`);
  const set = new Set(COUNTRIES);
  for (const u of used) set.add(u.country);
  res.set('Cache-Control', 'public, max-age=3600');
  res.json({ countries: ['Australia', ...[...set].filter((c) => c !== 'Australia').sort((a, b) => a.localeCompare(b))], withListings: used.map((u) => u.country).sort(), states: AU_STATES });
});
r.get('/places/suburbs', async (req, res) => {
  res.json({ items: await suburbs(req.query.q, req.query.state, req.query.limit) });
});
r.get('/places/nearest', async (req, res) => {
  const place = await nearest(Number(req.query.lat), Number(req.query.lng));
  res.json({ place });
});

r.get('/stats', async (_req, res) => {
  const rows = await db.many(`SELECT type, count(*)::int AS n FROM profiles WHERE NOT is_del AND is_pub AND NOT is_hld GROUP BY type`);
  const ratings = await db.one(`SELECT count(*)::int AS n FROM ratings WHERE NOT is_del AND is_pub`);
  res.json({ byType: Object.fromEntries(rows.map((x) => [x.type, x.n])), ratings: ratings.n });
});

r.get('/featured', async (_req, res) => {
  const rows = await db.many(
    `SELECT p.id, p.type, p.name, p.suburb, p.state, p.country, p.photo_url, p.rating_avg, p.rating_count, p.plan, s.name AS specialty
       FROM profiles p LEFT JOIN specialties s ON s.id=p.specialty_id
      WHERE NOT p.is_del AND p.is_pub AND NOT p.is_hld
      ORDER BY (p.plan='premium') DESC, p.rating_avg * ln(p.rating_count + 1) DESC, p.id LIMIT 8`);
  res.json({ items: rows });
});

r.get('/search', async (req, res) => {
  res.json(await searchProfiles(req.query));
});

r.get('/suggest', async (req, res) => {
  res.json(await nameSuggestions(req.query.q, TYPE_KEYS.includes(req.query.type) ? req.query.type : null));
});
r.get('/locations', async (req, res) => {
  res.json({ items: await locationSuggestions(req.query.q) });
});

r.get('/profiles/:id', async (req, res) => {
  const id = Number(req.params.id);
  const manage = await canManageProfile(req.user, id);
  const p = await getProfile(id, { includePrivate: manage, includeHidden: manage });
  if (!p) throw new HttpError(404, 'This listing is not available.');
  p.canManage = manage;
  p.ratingCategories = ratingCategories(p.type);
  if (req.user) {
    p.myRating = await db.one('SELECT id, scores, overall, comment FROM ratings WHERE profile_id=$1 AND user_id=$2 AND NOT is_del', [id, req.user.id]);
    p.myClaim = await db.one(`SELECT id, plan, status, expires_at FROM claims WHERE profile_id=$1 AND user_id=$2 ORDER BY id DESC LIMIT 1`, [id, req.user.id]);
  }
  if (!manage) {
    // Visit tracking (the legacy "profile visits" report). Owners viewing their own page are not counted.
    db.query('INSERT INTO profile_visits(profile_id, user_id, ip, source) VALUES ($1,$2,$3,$4)',
      [id, req.user?.id || null, (req.ip || '').slice(0, 64), String(req.query.src || req.get('referer') || '').slice(0, 200)]).catch(() => {});
  }
  res.json(p);
});

r.get('/profiles/:id/ratings', async (req, res) => {
  const id = Number(req.params.id);
  const sort = req.query.sort === 'helpful' ? 'r.likes - r.dislikes DESC, r.created_at DESC' : req.query.sort === 'lowest' ? 'r.overall ASC, r.created_at DESC' : req.query.sort === 'highest' ? 'r.overall DESC, r.created_at DESC' : 'r.created_at DESC';
  const rows = await db.many(
    `SELECT r.id, r.scores, r.overall, r.comment, r.likes, r.dislikes, r.created_at, u.name AS author,
            ${req.user ? `(SELECT vote FROM rating_votes v WHERE v.rating_id=r.id AND v.user_id=${Number(req.user.id)})` : 'NULL'} AS my_vote,
            COALESCE((SELECT json_agg(json_build_object('id', x.id, 'message', x.message, 'created_at', x.created_at) ORDER BY x.id)
                        FROM rating_replies x WHERE x.rating_id=r.id AND x.is_public), '[]'::json) AS replies
       FROM ratings r JOIN users u ON u.id=r.user_id
      WHERE r.profile_id=$1 AND r.is_pub AND NOT r.is_hld AND NOT r.is_del
      ORDER BY ${sort} LIMIT 200`, [id]);
  const p = await db.one('SELECT ai_summary, ai_summary_at, plan FROM profiles WHERE id=$1', [id]);
  res.json({ items: rows.map((x) => ({ ...x, author: x.author ? x.author.split(' ')[0] : 'Member' })), aiSummary: p?.ai_summary || null, aiSummaryAt: p?.ai_summary_at || null });
});

r.post('/profiles/:id/ratings', requireUser, writeLimiter, async (req, res) => {
  const id = Number(req.params.id);
  const p = await db.one('SELECT id, type, claimed_by FROM profiles WHERE id=$1 AND NOT is_del AND is_pub AND NOT is_hld', [id]);
  if (!p) throw new HttpError(404, 'Listing not found.');
  if (p.claimed_by === req.user.id) throw new HttpError(403, 'You cannot rate a listing you manage.');
  const cats = ratingCategories(p.type).map(([k]) => k);
  const body = z.object({ scores: z.record(z.coerce.number().int().min(1).max(5)), comment: z.string().trim().max(4000).optional().default('') }).parse(req.body);
  const scores = Object.fromEntries(cats.filter((c) => body.scores[c]).map((c) => [c, body.scores[c]]));
  if (Object.keys(scores).length < Math.min(3, cats.length)) throw new HttpError(400, 'Please score at least three categories.');
  const vals = Object.values(scores);
  const overall = Math.round((vals.reduce((a, b) => a + b, 0) / vals.length) * 100) / 100;
  const hold = (await getSetting('ratings.moderate')) === 'true';
  const row = await db.one(
    `INSERT INTO ratings(profile_id, user_id, scores, overall, comment, is_hld) VALUES ($1,$2,$3,$4,$5,$6)
     ON CONFLICT (profile_id, user_id) DO UPDATE SET scores=EXCLUDED.scores, overall=EXCLUDED.overall, comment=EXCLUDED.comment, is_del=false, updated_at=now()
     RETURNING id, is_hld`,
    [id, req.user.id, JSON.stringify(scores), overall, body.comment, hold],
  );
  await recomputeRatings(id);
  await db.query('UPDATE profiles SET ai_summary=NULL WHERE id=$1', [id]);
  res.status(201).json({ id: row.id, held: row.is_hld });
});

r.delete('/ratings/:id', requireUser, async (req, res) => {
  const row = await db.one('UPDATE ratings SET is_del=true WHERE id=$1 AND user_id=$2 RETURNING profile_id', [Number(req.params.id), req.user.id]);
  if (!row) throw new HttpError(404, 'Review not found.');
  await recomputeRatings(row.profile_id);
  res.json({ ok: true });
});

r.post('/ratings/:id/vote', requireUser, writeLimiter, async (req, res) => {
  const id = Number(req.params.id);
  const { vote } = z.object({ vote: z.union([z.literal(1), z.literal(-1), z.literal(0)]) }).parse(req.body);
  if (vote === 0) await db.query('DELETE FROM rating_votes WHERE rating_id=$1 AND user_id=$2', [id, req.user.id]);
  else await db.query('INSERT INTO rating_votes VALUES ($1,$2,$3) ON CONFLICT (rating_id,user_id) DO UPDATE SET vote=EXCLUDED.vote', [id, req.user.id, vote]);
  const c = await db.one(`UPDATE ratings SET likes=(SELECT count(*) FROM rating_votes WHERE rating_id=$1 AND vote=1), dislikes=(SELECT count(*) FROM rating_votes WHERE rating_id=$1 AND vote=-1) WHERE id=$1 RETURNING likes, dislikes`, [id]);
  res.json(c);
});

r.post('/profiles/:id/quotes', writeLimiter, async (req, res) => {
  const id = Number(req.params.id);
  const p = await db.one(`SELECT id, name, email, details FROM profiles WHERE id=$1 AND NOT is_del AND is_pub`, [id]);
  if (!p) throw new HttpError(404, 'Listing not found.');
  const b = z.object({
    name: z.string().trim().min(1).max(120), email: z.string().trim().email().max(200), phone: z.string().max(40).optional(),
    country: z.string().max(80).optional(), treatment: z.string().max(300).optional(), travel_date: z.string().max(40).optional(), message: z.string().max(4000).optional(),
  }).parse(req.body);
  const q = await db.one(
    `INSERT INTO quotes(profile_id, user_id, name, email, phone, country, treatment, travel_date, message) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
    [id, req.user?.id || null, b.name, b.email, b.phone || null, b.country || null, b.treatment || null, b.travel_date || null, b.message || null],
  );
  const to = p.details?.contact_email || p.email;
  if (to) {
    sendMail({ to, replyTo: b.email, subject: `Quote request via Askmedi: ${b.treatment || 'treatment enquiry'}`,
      text: `${b.name} (${b.email}${b.phone ? ', ' + b.phone : ''}) from ${b.country || 'n/a'} asked for a quote.\nTreatment: ${b.treatment || ''}\nPreferred travel date: ${b.travel_date || ''}\n\n${b.message || ''}` }).catch(() => {});
  }
  res.status(201).json({ id: q.id });
});

r.post('/contact', writeLimiter, async (req, res) => {
  const b = z.object({ name: z.string().trim().min(1).max(120), email: z.string().trim().email(), subject: z.string().max(200).optional(), message: z.string().trim().min(5).max(5000) }).parse(req.body);
  await db.query('INSERT INTO contact_messages(name, email, subject, message) VALUES ($1,$2,$3,$4)', [b.name, b.email, b.subject || null, b.message]);
  const support = await getSetting('site.support_email');
  if (support) sendMail({ to: support, replyTo: b.email, subject: `Contact form: ${b.subject || 'message'}`, text: `${b.name} <${b.email}>\n\n${b.message}` }).catch(() => {});
  res.status(201).json({ ok: true });
});

// "Add a doctor / listing": signed-in users suggest a listing; it is unpublished until an admin approves it.
r.post('/listings/suggest', requireUser, writeLimiter, async (req, res) => {
  const type = String(req.body.type || '');
  if (!PROFILE_TYPES[type]) throw new HttpError(400, 'Choose a listing type.');
  const id = await saveProfile({ type, input: req.body, userId: req.user.id, adminFields: { is_pub: false } });
  await audit(req.user.id, 'listing.suggest', `profile:${id}`);
  res.status(201).json({ id, pending: true });
});

r.get('/images/:id', async (req, res) => {
  const img = await db.one(`SELECT i.mime, i.data, p.is_del FROM profile_images i LEFT JOIN profiles p ON p.id=i.profile_id WHERE i.id=$1`, [Number(req.params.id)]);
  if (!img || img.is_del) throw new HttpError(404, 'Image not found.');
  res.set('Content-Type', img.mime).set('Cache-Control', 'public, max-age=86400').send(Buffer.from(img.data));
});

export default r;
