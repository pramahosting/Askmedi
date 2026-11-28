import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { db } from '../db.js';
import { ADMIN_ONLY_FIELDS, DETAIL_FIELDS, PROFILE_TYPES, TYPE_KEYS } from '../catalog.js';
import { HttpError, requireAdmin, audit, publicUser } from '../services/auth.js';
import { searchProfiles, getProfile, saveProfile, recomputeRatings } from '../services/profiles.js';
import { settingsForAdmin, setSettings, getSetting } from '../services/settings.js';
import { activateClaim } from '../services/claims.js';
import { importCsv, templateColumns, toCsv } from '../services/csvImport.js';
import { sendMail } from '../services/mail.js';
import { testConnection } from '../ai/groq.js';

const r = Router();
r.use(requireAdmin);
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 25 * 1024 * 1024 } });
const idParam = (req) => Number(req.params.id);

// ---------- Dashboard ----------
r.get('/dashboard', async (_req, res) => {
  const [byType, users, ratings, pendingClaims, revenue, visits, ratingDays, topVisited, contact, quotes, unpublished] = await Promise.all([
    db.many(`SELECT type, count(*) FILTER (WHERE NOT is_del AND is_pub AND NOT is_hld)::int AS active, count(*) FILTER (WHERE is_hld AND NOT is_del)::int AS held,
                    count(*) FILTER (WHERE is_del)::int AS deleted, count(*) FILTER (WHERE NOT is_pub AND NOT is_del)::int AS unpublished,
                    count(*) FILTER (WHERE claimed_by IS NOT NULL AND NOT is_del)::int AS claimed FROM profiles GROUP BY type`),
    db.one(`SELECT count(*)::int AS total, count(*) FILTER (WHERE role='owner')::int AS owners, count(*) FILTER (WHERE created_at > now() - interval '30 days')::int AS new30 FROM users`),
    db.one(`SELECT count(*) FILTER (WHERE NOT is_del)::int AS total, count(*) FILTER (WHERE is_hld AND NOT is_del)::int AS held FROM ratings`),
    db.one(`SELECT count(*)::int AS n FROM claims WHERE status='pending'`),
    db.one(`SELECT COALESCE(sum(amount),0)::float AS total, COALESCE(sum(amount) FILTER (WHERE created_at > now() - interval '30 days'),0)::float AS last30 FROM payments WHERE status='completed' AND gateway <> 'simulated'`),
    db.many(`SELECT to_char(date_trunc('day', created_at),'YYYY-MM-DD') AS day, count(*)::int AS n FROM profile_visits WHERE created_at > now() - interval '30 days' GROUP BY 1 ORDER BY 1`),
    db.many(`SELECT to_char(date_trunc('day', created_at),'YYYY-MM-DD') AS day, count(*)::int AS n FROM ratings WHERE created_at > now() - interval '30 days' GROUP BY 1 ORDER BY 1`),
    db.many(`SELECT p.id, p.name, p.type, count(*)::int AS n FROM profile_visits v JOIN profiles p ON p.id=v.profile_id WHERE v.created_at > now() - interval '30 days' GROUP BY p.id ORDER BY n DESC LIMIT 10`),
    db.one(`SELECT count(*)::int AS n FROM contact_messages WHERE NOT handled`),
    db.one(`SELECT count(*)::int AS n FROM quotes WHERE status='new'`),
    db.one(`SELECT count(*)::int AS n FROM profiles WHERE NOT is_pub AND NOT is_del`),
  ]);
  res.json({ byType, users, ratings, pendingClaims: pendingClaims.n, revenue, visits, ratingDays, topVisited, newContact: contact.n, newQuotes: quotes.n, pendingListings: unpublished.n });
});

// ---------- Profiles ----------
r.get('/profiles', async (req, res) => res.json(await searchProfiles({ ...req.query, sort: req.query.sort || 'newest' }, { admin: true })));
r.get('/profiles/:id', async (req, res) => {
  const p = await getProfile(idParam(req), { includePrivate: true, includeHidden: true });
  if (!p) throw new HttpError(404, 'Profile not found.');
  const owner = p.claimed_by ? await db.one('SELECT id, name, email FROM users WHERE id=$1', [p.claimed_by]) : null;
  res.json({ ...p, owner });
});

function adminFields(body) {
  const out = {};
  for (const k of ADMIN_ONLY_FIELDS) {
    if (body[k] === undefined) continue;
    if (['is_verified', 'is_pub', 'is_hld'].includes(k)) out[k] = !!body[k];
    else if (k === 'priority') out[k] = Number(body[k]) || 0;
    else if (k === 'plan') out[k] = ['basic', 'standard', 'premium'].includes(body[k]) ? body[k] : null;
    else if (k === 'claim_expires_at') out[k] = body[k] ? new Date(body[k]) : null;
  }
  return out;
}

r.post('/profiles', async (req, res) => {
  const type = String(req.body.type || '');
  if (!TYPE_KEYS.includes(type)) throw new HttpError(400, 'Choose a listing type.');
  const id = await saveProfile({ type, input: req.body, userId: req.user.id, adminFields: adminFields(req.body) });
  await audit(req.user.id, 'admin.profile.create', `profile:${id}`);
  res.status(201).json({ id });
});
r.put('/profiles/:id', async (req, res) => {
  const p = await db.one('SELECT type FROM profiles WHERE id=$1', [idParam(req)]);
  if (!p) throw new HttpError(404, 'Profile not found.');
  await saveProfile({ id: idParam(req), type: p.type, input: req.body, userId: req.user.id, adminFields: adminFields(req.body) });
  await audit(req.user.id, 'admin.profile.edit', `profile:${idParam(req)}`);
  res.json({ ok: true });
});

const ACTIONS = {
  hold: 'is_hld=true', unhold: 'is_hld=false', publish: 'is_pub=true', unpublish: 'is_pub=false',
  delete: 'is_del=true', undelete: 'is_del=false, del_reason=NULL', verify: 'is_verified=true', unverify: 'is_verified=false',
  release: 'claimed_by=NULL, plan=NULL, priority=0, claim_expires_at=NULL',
};
r.post('/profiles/bulk', async (req, res) => {
  const b = z.object({ ids: z.array(z.number().int()).min(1).max(1000), action: z.enum([...Object.keys(ACTIONS), 'purge']), reason: z.string().max(500).optional() }).parse(req.body);
  if (b.action === 'purge') {
    const n = await db.query('DELETE FROM profiles WHERE id = ANY($1::int[]) AND is_del', [b.ids]);
    await audit(req.user.id, 'admin.profile.purge', null, { ids: b.ids });
    return res.json({ affected: n.rowCount });
  }
  const n = await db.query(`UPDATE profiles SET ${ACTIONS[b.action]}${b.action === 'delete' ? ', del_reason=$2' : ''}, updated_at=now() WHERE id = ANY($1::int[])`,
    b.action === 'delete' ? [b.ids, b.reason || null] : [b.ids]);
  if (b.action === 'release') await db.query(`UPDATE claims SET status='cancelled' WHERE profile_id = ANY($1::int[]) AND status IN ('active','pending')`, [b.ids]);
  await audit(req.user.id, `admin.profile.${b.action}`, null, { ids: b.ids });
  res.json({ affected: n.rowCount });
});
// Permanent delete (only after soft delete, like the legacy "PermanentDelete...").
r.delete('/profiles/:id', async (req, res) => {
  const n = await db.query('DELETE FROM profiles WHERE id=$1 AND is_del', [idParam(req)]);
  if (!n.rowCount) throw new HttpError(400, 'Delete the listing first; permanent delete only removes deleted listings.');
  await audit(req.user.id, 'admin.profile.purge', `profile:${idParam(req)}`);
  res.json({ ok: true });
});

r.get('/profiles/:id/report', async (req, res) => {
  const id = idParam(req);
  const p = await db.one('SELECT id, type, name, rating_avg, rating_count, rating_scores FROM profiles WHERE id=$1', [id]);
  if (!p) throw new HttpError(404, 'Profile not found.');
  const dist = await db.many(`SELECT round(overall)::int AS stars, count(*)::int AS n FROM ratings WHERE profile_id=$1 AND NOT is_del GROUP BY 1 ORDER BY 1`, [id]);
  const visits = await db.many(`SELECT to_char(date_trunc('day', created_at),'YYYY-MM-DD') AS day, count(*)::int AS n FROM profile_visits WHERE profile_id=$1 AND created_at > now() - interval '90 days' GROUP BY 1 ORDER BY 1`, [id]);
  res.json({ profile: p, categories: PROFILE_TYPES[p.type].ratings, distribution: dist, visits });
});

// ---------- Ratings moderation ----------
r.get('/ratings', async (req, res) => {
  const where = ['TRUE'];
  const params = [];
  if (req.query.profile_id) { params.push(Number(req.query.profile_id)); where.push(`r.profile_id=$${params.length}`); }
  if (req.query.type && TYPE_KEYS.includes(req.query.type)) { params.push(req.query.type); where.push(`p.type=$${params.length}`); }
  if (req.query.status === 'held') where.push('r.is_hld AND NOT r.is_del');
  else if (req.query.status === 'deleted') where.push('r.is_del');
  else where.push('NOT r.is_del');
  if (req.query.q) { params.push(`%${req.query.q}%`); where.push(`(r.comment ILIKE $${params.length} OR p.name ILIKE $${params.length} OR u.email ILIKE $${params.length})`); }
  res.json({ items: await db.many(
    `SELECT r.id, r.profile_id, r.overall, r.scores, r.comment, r.is_hld, r.is_del, r.likes, r.dislikes, r.created_at, p.name AS profile_name, p.type, u.name AS author, u.email AS author_email,
            (SELECT count(*)::int FROM rating_replies x WHERE x.rating_id=r.id) AS replies
       FROM ratings r JOIN profiles p ON p.id=r.profile_id JOIN users u ON u.id=r.user_id
      WHERE ${where.join(' AND ')} ORDER BY r.created_at DESC LIMIT 500`, params) });
});
r.post('/ratings/:id/:action', async (req, res) => {
  const set = { hold: 'is_hld=true', approve: 'is_hld=false, is_pub=true', delete: 'is_del=true', undelete: 'is_del=false' }[req.params.action];
  if (!set) throw new HttpError(400, 'Unknown action.');
  const row = await db.one(`UPDATE ratings SET ${set}, updated_at=now() WHERE id=$1 RETURNING profile_id`, [idParam(req)]);
  if (!row) throw new HttpError(404, 'Review not found.');
  await recomputeRatings(row.profile_id);
  await audit(req.user.id, `admin.rating.${req.params.action}`, `rating:${idParam(req)}`);
  res.json({ ok: true });
});

// ---------- Masters: specialties, procedures/conditions, lookups ----------
const masters = {
  specialties: { table: 'specialties', fields: ['name', 'plural', 'title', 'image', 'group_types', 'sort', 'is_pub'], order: 'sort, name' },
  conditions: { table: 'conditions', fields: ['name', 'kind', 'group_types', 'is_pub'], order: 'kind, name' },
  lookups: { table: 'lookups', fields: ['group_key', 'value', 'label', 'description', 'sort', 'is_pub'], order: 'group_key, sort, label' },
};
for (const [path, m] of Object.entries(masters)) {
  r.get(`/${path}`, async (req, res) => {
    const del = req.query.deleted === 'true';
    const extra = path === 'specialties' ? `, (SELECT count(*)::int FROM profiles p WHERE p.specialty_id=t.id AND NOT p.is_del) AS used` : '';
    res.json({ items: await db.many(`SELECT t.*${extra} FROM ${m.table} t WHERE t.is_del = $1 ORDER BY ${m.order}`, [del]) });
  });
  const clean = (body) => {
    const out = {};
    for (const f of m.fields) {
      if (body[f] === undefined) continue;
      if (f === 'group_types') out[f] = (Array.isArray(body[f]) ? body[f] : String(body[f]).split(/[|,]/)).map((s) => String(s).trim()).filter((t) => TYPE_KEYS.includes(t));
      else if (f === 'sort') out[f] = Number(body[f]) || 0;
      else if (f === 'is_pub') out[f] = !!body[f];
      else if (f === 'kind') out[f] = body[f] === 'C' ? 'C' : 'P';
      else out[f] = body[f] === '' ? null : String(body[f]).trim();
    }
    if ('name' in out && !out.name) throw new HttpError(400, 'Name is required.');
    if (path === 'lookups' && body.value === undefined && out.label) out.value = out.label;
    return out;
  };
  r.post(`/${path}`, async (req, res) => {
    const v = clean(req.body);
    const keys = Object.keys(v);
    try {
      const row = await db.one(`INSERT INTO ${m.table}(${keys.join(',')}) VALUES (${keys.map((_, i) => `$${i + 1}`).join(',')}) RETURNING *`, keys.map((k) => v[k]));
      res.status(201).json(row);
    } catch (e) {
      if (e.code === '23505' || /duplicate key/.test(e.message)) throw new HttpError(409, 'That name already exists.');
      throw e;
    }
  });
  r.put(`/${path}/:id`, async (req, res) => {
    const v = clean(req.body);
    const keys = Object.keys(v);
    if (!keys.length) return res.json({ ok: true });
    const row = await db.one(`UPDATE ${m.table} SET ${keys.map((k, i) => `${k}=$${i + 2}`).join(', ')} WHERE id=$1 RETURNING *`, [idParam(req), ...keys.map((k) => v[k])]);
    if (!row) throw new HttpError(404, 'Not found.');
    res.json(row);
  });
  r.post(`/${path}/:id/delete`, async (req, res) => { await db.query(`UPDATE ${m.table} SET is_del=true WHERE id=$1`, [idParam(req)]); res.json({ ok: true }); });
  r.post(`/${path}/:id/undelete`, async (req, res) => { await db.query(`UPDATE ${m.table} SET is_del=false WHERE id=$1`, [idParam(req)]); res.json({ ok: true }); });
  r.post(`/${path}/:id/hold`, async (req, res) => { await db.query(`UPDATE ${m.table} SET is_pub = NOT is_pub WHERE id=$1`, [idParam(req)]); res.json({ ok: true }); });
  r.delete(`/${path}/:id`, async (req, res) => {
    const n = await db.query(`DELETE FROM ${m.table} WHERE id=$1 AND is_del`, [idParam(req)]);
    if (!n.rowCount) throw new HttpError(400, 'Delete it first; permanent delete only removes deleted entries.');
    res.json({ ok: true });
  });
}

// ---------- CSV import / export ----------
r.get('/import/:kind/template', (req, res) => {
  const kind = req.params.kind;
  if (![...TYPE_KEYS, 'specialties', 'conditions'].includes(kind)) throw new HttpError(404, 'Unknown template.');
  res.set('Content-Type', 'text/csv').set('Content-Disposition', `attachment; filename="askmedi-${kind}-template.csv"`).send(toCsv(templateColumns(kind), []));
});
r.post('/import/:kind', upload.single('file'), async (req, res) => {
  if (!req.file) throw new HttpError(400, 'Choose a CSV file.');
  const kind = req.params.kind;
  if (![...TYPE_KEYS, 'specialties', 'conditions'].includes(kind)) throw new HttpError(404, 'Unknown import type.');
  const out = await importCsv(kind, req.file.buffer, { userId: req.user.id, dryRun: req.query.dry_run === 'true' });
  await audit(req.user.id, 'admin.import', kind, { inserted: out.inserted, updated: out.updated, errors: out.errors.length, dryRun: out.dryRun });
  res.json(out);
});
r.get('/export/:kind', async (req, res) => {
  const kind = req.params.kind;
  if (!TYPE_KEYS.includes(kind)) throw new HttpError(404, 'Unknown export type.');
  const rows = await db.many(
    `SELECT p.*, s.name AS specialty,
            (SELECT string_agg(s2.name, '|') FROM profile_specialties ps JOIN specialties s2 ON s2.id=ps.specialty_id WHERE ps.profile_id=p.id) AS other_specialties,
            (SELECT string_agg(c.name, '|') FROM profile_conditions pc JOIN conditions c ON c.id=pc.condition_id WHERE pc.profile_id=p.id) AS conditions
       FROM profiles p LEFT JOIN specialties s ON s.id=p.specialty_id WHERE p.type=$1 AND NOT p.is_del ORDER BY p.id`, [kind]);
  const cols = templateColumns(kind);
  const flat = rows.map((p) => ({ ...p, ...(p.details || {}) }));
  res.set('Content-Type', 'text/csv').set('Content-Disposition', `attachment; filename="askmedi-${kind}-${new Date().toISOString().slice(0, 10)}.csv"`).send(toCsv(cols, flat));
});

// ---------- Claims, payments ----------
r.get('/claims', async (req, res) => {
  const status = ['pending', 'active', 'expired', 'cancelled', 'rejected'].includes(req.query.status) ? req.query.status : null;
  res.json({ items: await db.many(
    `SELECT c.*, p.name AS profile_name, p.type, u.name AS user_name, u.email AS user_email,
            (SELECT json_agg(json_build_object('id',y.id,'amount',y.amount,'currency',y.currency,'gateway',y.gateway,'status',y.status,'gateway_ref',y.gateway_ref,'created_at',y.created_at) ORDER BY y.id) FROM payments y WHERE y.claim_id=c.id) AS payments
       FROM claims c JOIN profiles p ON p.id=c.profile_id JOIN users u ON u.id=c.user_id
      ${status ? 'WHERE c.status=$1' : ''} ORDER BY c.id DESC LIMIT 500`, status ? [status] : []) });
});
r.post('/claims/:id/approve', async (req, res) => {
  const c = await db.one('SELECT * FROM claims WHERE id=$1', [idParam(req)]);
  if (!c) throw new HttpError(404, 'Claim not found.');
  await activateClaim(c.id, { renewal: c.is_renewal });
  const u = await db.one('SELECT email, name FROM users WHERE id=$1', [c.user_id]);
  const site = await getSetting('site.name');
  sendMail({ to: u.email, subject: `${site}: your listing claim is approved`, text: `Hello ${u.name},\n\nYour claim has been approved. Sign in and open My listings to manage it.\n\n${site}` }).catch(() => {});
  await audit(req.user.id, 'admin.claim.approve', `claim:${c.id}`);
  res.json({ ok: true });
});
r.post('/claims/:id/reject', async (req, res) => {
  await db.query(`UPDATE claims SET status='rejected', note=COALESCE($2, note) WHERE id=$1`, [idParam(req), req.body?.note || null]);
  await audit(req.user.id, 'admin.claim.reject', `claim:${idParam(req)}`);
  res.json({ ok: true });
});
r.get('/payments', async (_req, res) => {
  res.json({ items: await db.many(`SELECT y.*, p.name AS profile_name, u.email AS user_email FROM payments y LEFT JOIN profiles p ON p.id=y.profile_id LEFT JOIN users u ON u.id=y.user_id ORDER BY y.id DESC LIMIT 500`) });
});

// ---------- Users ----------
r.get('/users', async (req, res) => {
  const q = req.query.q ? `%${req.query.q}%` : null;
  const rows = await db.many(
    `SELECT u.*, (SELECT count(*)::int FROM ratings r WHERE r.user_id=u.id AND NOT r.is_del) AS reviews,
            (SELECT count(*)::int FROM profiles p WHERE p.claimed_by=u.id AND NOT p.is_del) AS listings
       FROM users u ${q ? 'WHERE u.email ILIKE $1 OR u.name ILIKE $1' : ''} ORDER BY u.id DESC LIMIT 500`, q ? [q] : []);
  res.json({ items: rows.map((u) => ({ ...publicUser(u), isActive: u.is_active, lastLoginAt: u.last_login_at, reviews: u.reviews, listings: u.listings })) });
});
r.put('/users/:id', async (req, res) => {
  const b = z.object({ role: z.enum(['user', 'owner', 'admin']).optional(), is_active: z.boolean().optional() }).parse(req.body);
  if (idParam(req) === req.user.id && (b.role && b.role !== 'admin' || b.is_active === false)) throw new HttpError(400, 'You cannot remove your own administrator access.');
  await db.query('UPDATE users SET role=COALESCE($2,role), is_active=COALESCE($3,is_active) WHERE id=$1', [idParam(req), b.role ?? null, b.is_active ?? null]);
  await audit(req.user.id, 'admin.user.update', `user:${idParam(req)}`, b);
  res.json({ ok: true });
});

// ---------- Messages ----------
r.get('/contact', async (_req, res) => res.json({ items: await db.many('SELECT * FROM contact_messages ORDER BY id DESC LIMIT 500') }));
r.post('/contact/:id/handled', async (req, res) => { await db.query('UPDATE contact_messages SET handled=NOT handled WHERE id=$1', [idParam(req)]); res.json({ ok: true }); });
r.get('/quotes', async (_req, res) => res.json({ items: await db.many('SELECT q.*, p.name AS profile_name FROM quotes q JOIN profiles p ON p.id=q.profile_id ORDER BY q.id DESC LIMIT 500') }));
r.post('/email', async (req, res) => {
  const b = z.object({ to: z.string().email(), subject: z.string().min(1).max(200), message: z.string().min(1).max(10000) }).parse(req.body);
  const out = await sendMail({ to: b.to, subject: b.subject, text: b.message });
  await audit(req.user.id, 'admin.email', b.to, { subject: b.subject });
  res.json(out);
});

// ---------- Images ----------
r.get('/images', async (_req, res) => res.json({ items: await db.many(`SELECT i.id, i.profile_id, i.filename, i.mime, i.size, i.is_photo, i.created_at, p.name AS profile_name FROM profile_images i LEFT JOIN profiles p ON p.id=i.profile_id ORDER BY i.id DESC LIMIT 500`) }));
r.delete('/images/:id', async (req, res) => {
  const img = await db.one('DELETE FROM profile_images WHERE id=$1 RETURNING profile_id, is_photo', [idParam(req)]);
  if (img?.is_photo) await db.query('UPDATE profiles SET photo_url=NULL WHERE id=$1', [img.profile_id]);
  res.json({ ok: true });
});

// ---------- Settings ----------
r.get('/settings', async (_req, res) => res.json({ settings: await settingsForAdmin(), detailFields: DETAIL_FIELDS }));
r.put('/settings', async (req, res) => {
  await setSettings(req.body || {});
  await audit(req.user.id, 'admin.settings', null, { keys: Object.keys(req.body || {}) });
  res.json({ settings: await settingsForAdmin() });
});
r.post('/settings/test-ai', async (_req, res) => {
  try { res.json(await testConnection()); } catch (e) { res.json({ ok: false, error: e.message }); }
});
r.post('/settings/test-email', async (req, res) => {
  try {
    const out = await sendMail({ to: req.body?.to || req.user.email, subject: 'Askmedi test email', text: 'Email settings work.' });
    res.json({ ok: out.delivered, logged: out.logged });
  } catch (e) { res.json({ ok: false, error: e.message }); }
});

r.get('/audit', async (_req, res) => res.json({ items: await db.many(`SELECT a.*, u.email FROM audit_log a LEFT JOIN users u ON u.id=a.user_id ORDER BY a.id DESC LIMIT 300`) }));

export default r;
