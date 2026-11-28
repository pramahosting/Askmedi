import { db } from '../db.js';
import { CORE_FIELDS, DETAIL_FIELDS, PROFILE_TYPES, TYPE_KEYS, ratingCategories } from '../catalog.js';
import { HttpError } from './auth.js';
import { findLocality } from './places.js';

const BOOL_FIELDS = new Set(['accepting_new_patients', 'telehealth']);
const NUM_FIELDS = new Set(['lat', 'lng']);

export function addressLine(p) {
  const street = [p.unit_number, p.street_number, p.street].filter(Boolean).join(' ');
  return [p.building, street, p.suburb, [p.state, p.postcode].filter(Boolean).join(' '), p.country && p.country !== 'Australia' ? p.country : null]
    .filter((x) => x && String(x).trim()).join(', ');
}

function displayName(p) {
  if (p.name && p.name.trim()) return p.name.trim();
  return [p.first_name, p.middle_name, p.last_name].filter(Boolean).join(' ').trim();
}

function cleanValue(field, kind, v) {
  if (v === undefined) return undefined;
  if (v === '' || v === null) return kind === 'list' || kind === 'multi' || kind === 'table' ? [] : null;
  switch (kind) {
    case 'bool': return v === true || /^(1|true|yes|y|on)$/i.test(String(v));
    case 'number': { const n = Number(v); return Number.isFinite(n) ? n : null; }
    case 'list':
    case 'multi': return Array.isArray(v) ? v.map(String).map((s) => s.trim()).filter(Boolean) : String(v).split(/[,;|]/).map((s) => s.trim()).filter(Boolean);
    case 'table': return Array.isArray(v) ? v.filter((r) => r && typeof r === 'object' && Object.values(r).some((x) => String(x ?? '').trim())) : [];
    default: return String(v).slice(0, 20000);
  }
}

export function normaliseInput(type, input) {
  if (!TYPE_KEYS.includes(type)) throw new HttpError(400, 'Unknown profile type.');
  const core = {};
  for (const f of CORE_FIELDS) {
    if (input[f] === undefined) continue;
    let v = input[f];
    if (BOOL_FIELDS.has(f)) v = v === null || v === '' ? null : v === true || /^(1|true|yes|y|on)$/i.test(String(v));
    else if (NUM_FIELDS.has(f)) { v = v === '' || v === null ? null : Number(v); if (!Number.isFinite(v)) v = null; }
    else v = v === null ? null : String(v).trim().slice(0, 20000) || null;
    core[f] = v;
  }
  if (core.lat != null && (core.lat < -90 || core.lat > 90)) core.lat = null;
  if (core.lng != null && (core.lng < -180 || core.lng > 180)) core.lng = null;
  for (const u of ['website', 'facebook', 'twitter', 'call_for_action_url', 'photo_url']) {
    if (core[u] && !/^https?:\/\//i.test(core[u]) && !core[u].startsWith('/api/')) core[u] = 'https://' + core[u];
  }
  const details = {};
  if (input.details && typeof input.details === 'object') {
    for (const fd of DETAIL_FIELDS[type]) {
      const v = cleanValue(fd.key, fd.kind, input.details[fd.key]);
      if (v !== undefined) details[fd.key] = v;
    }
  }
  const mailing = input.mailing && typeof input.mailing === 'object'
    ? Object.fromEntries(['building', 'po_box', 'street_number', 'street', 'suburb', 'state', 'postcode', 'country'].map((k) => [k, input.mailing[k] ? String(input.mailing[k]).slice(0, 300) : '']))
    : undefined;
  return { core, details, mailing };
}

async function buildSearchDoc(id, q = db) {
  const p = (await q.query(
    `SELECT p.*, s.name AS specialty_name,
       (SELECT string_agg(s2.name, ' ') FROM profile_specialties ps JOIN specialties s2 ON s2.id=ps.specialty_id WHERE ps.profile_id=p.id) AS other_specs,
       (SELECT string_agg(c.name, ' ') FROM profile_conditions pc JOIN conditions c ON c.id=pc.condition_id WHERE pc.profile_id=p.id) AS conds
     FROM profiles p LEFT JOIN specialties s ON s.id=p.specialty_id WHERE p.id=$1`, [id])).rows[0];
  if (!p) return;
  const d = p.details || {};
  const detailText = Object.values(d).map((v) => (Array.isArray(v) ? v.map((x) => (typeof x === 'object' ? Object.values(x).join(' ') : x)).join(' ') : typeof v === 'string' ? v : '')).join(' ');
  const doc = [p.name, p.trading_name, p.primary_practice, p.specialty_name, p.other_specs, p.conds, p.summary, p.biography,
    p.suburb, p.state, p.postcode, p.country, PROFILE_TYPES[p.type].label, detailText].filter(Boolean).join(' ').slice(0, 60000);
  await q.query('UPDATE profiles SET search_doc=$2 WHERE id=$1', [id, doc]);
}

export async function saveProfile({ id = null, type, input, userId = null, adminFields = {} }) {
  const { core, details, mailing } = normaliseInput(type, input);
  const nameFromParts = displayName({ ...core, name: core.name });
  if (id == null && !nameFromParts) throw new HttpError(400, 'A name is required.');
  if (core.name === null || core.name === undefined) { if (nameFromParts) core.name = nameFromParts; else delete core.name; }

  const specialtyId = input.specialty_id === '' ? null : input.specialty_id !== undefined ? Number(input.specialty_id) || null : undefined;
  const otherSpecs = Array.isArray(input.other_specialty_ids) ? input.other_specialty_ids.map(Number).filter(Boolean) : undefined;
  const condIds = Array.isArray(input.condition_ids) ? input.condition_ids.map(Number).filter(Boolean) : undefined;
  const linkIds = Array.isArray(input.linked_profile_ids) ? input.linked_profile_ids.map(Number).filter(Boolean) : undefined;
  const hours = Array.isArray(input.hours) ? input.hours : undefined;

  return db.tx(async (q) => {
    const cols = { ...core, ...adminFields };
    if (specialtyId !== undefined) cols.specialty_id = specialtyId;
    if (id == null) {
      cols.type = type;
      cols.details = JSON.stringify(details);
      cols.mailing = JSON.stringify(mailing || {});
      cols.created_by = userId;
      const keys = Object.keys(cols);
      const r = await q.query(
        `INSERT INTO profiles(${keys.join(',')}) VALUES (${keys.map((_, i) => `$${i + 1}`).join(',')}) RETURNING id`,
        keys.map((k) => cols[k]),
      );
      id = r.rows[0].id;
    } else {
      const sets = [];
      const vals = [id];
      for (const [k, v] of Object.entries(cols)) { vals.push(v); sets.push(`${k}=$${vals.length}`); }
      if (input.details) { vals.push(JSON.stringify(details)); sets.push(`details = details || $${vals.length}::jsonb`); }
      if (mailing) { vals.push(JSON.stringify(mailing)); sets.push(`mailing=$${vals.length}::jsonb`); }
      sets.push('updated_at=now()');
      const r = await q.query(`UPDATE profiles SET ${sets.join(', ')} WHERE id=$1 AND type IS NOT NULL RETURNING id`, vals);
      if (!r.rows.length) throw new HttpError(404, 'Profile not found.');
    }
    if (otherSpecs) {
      await q.query('DELETE FROM profile_specialties WHERE profile_id=$1', [id]);
      for (const s of new Set(otherSpecs)) await q.query('INSERT INTO profile_specialties VALUES ($1,$2) ON CONFLICT DO NOTHING', [id, s]);
    }
    if (condIds) {
      await q.query('DELETE FROM profile_conditions WHERE profile_id=$1', [id]);
      for (const c of new Set(condIds)) await q.query('INSERT INTO profile_conditions VALUES ($1,$2) ON CONFLICT DO NOTHING', [id, c]);
    }
    if (linkIds) {
      await q.query('DELETE FROM profile_links WHERE a_id=$1 OR b_id=$1', [id]);
      for (const other of new Set(linkIds)) {
        if (other === id) continue;
        await q.query('INSERT INTO profile_links SELECT LEAST($1::int,$2::int), GREATEST($1::int,$2::int) WHERE EXISTS (SELECT 1 FROM profiles WHERE id=$2) ON CONFLICT DO NOTHING', [id, other]);
      }
    }
    if (hours) await saveHours(id, hours, q);
    await buildSearchDoc(id, q);
    return id;
  });
}

export async function saveHours(profileId, hours, q = db) {
  await q.query('DELETE FROM working_hours WHERE profile_id=$1', [profileId]);
  for (const h of hours) {
    const day = Number(h.weekday);
    if (!(day >= 0 && day <= 6)) continue;
    const t = (s) => (s && /^\d{1,2}:\d{2}$/.test(s) ? s : null);
    await q.query('INSERT INTO working_hours VALUES ($1,$2,$3,$4,$5) ON CONFLICT (profile_id, weekday) DO UPDATE SET start_time=EXCLUDED.start_time, end_time=EXCLUDED.end_time, is_holiday=EXCLUDED.is_holiday',
      [profileId, day, t(h.start_time), t(h.end_time), !!h.is_holiday]);
  }
}

export async function recomputeRatings(profileId) {
  const p = await db.one('SELECT type FROM profiles WHERE id=$1', [profileId]);
  if (!p) return;
  const rows = await db.many('SELECT scores, overall FROM ratings WHERE profile_id=$1 AND is_pub AND NOT is_hld AND NOT is_del', [profileId]);
  const cats = ratingCategories(p.type).map(([k]) => k);
  const avg = {};
  for (const c of cats) {
    const vals = rows.map((r) => Number(r.scores?.[c])).filter((n) => n >= 1 && n <= 5);
    avg[c] = vals.length ? Math.round((vals.reduce((a, b) => a + b, 0) / vals.length) * 100) / 100 : null;
  }
  const overall = rows.length ? Math.round((rows.reduce((a, r) => a + Number(r.overall), 0) / rows.length) * 100) / 100 : 0;
  await db.query('UPDATE profiles SET rating_count=$2, rating_avg=$3, rating_scores=$4 WHERE id=$1', [profileId, rows.length, overall, JSON.stringify(avg)]);
}

const DIST = (latP, lngP) => `(6371 * acos(LEAST(1, GREATEST(-1, cos(radians(${latP})) * cos(radians(p.lat)) * cos(radians(p.lng) - radians(${lngP})) + sin(radians(${latP})) * sin(radians(p.lat))))))`;

// Turns a typed place ("Parramatta", "2150", "Carlton VIC") into coordinates using
// the listings already in the database, so no external geocoding key is needed.
export async function resolvePlace(text) {
  const t = String(text || '').trim();
  if (!t) return null;
  const loc = await findLocality(t).catch(() => null);
  if (loc) return { lat: Number(loc.lat), lng: Number(loc.lng), label: `${loc.locality} ${loc.state} ${loc.postcode}` };
  const m = t.match(/^(.*?)[,\s]*(\b(?:NSW|VIC|QLD|SA|WA|TAS|NT|ACT)\b)?[,\s]*(\d{4})?$/i);
  const place = (m?.[1] || t).trim();
  const state = m?.[2] || null;
  const postcode = m?.[3] || (/^\d{4}$/.test(t) ? t : null);
  const r = await db.one(
    `SELECT avg(lat) AS lat, avg(lng) AS lng, count(*)::int AS n, min(suburb) AS suburb, min(state) AS state
       FROM profiles p
      WHERE lat IS NOT NULL AND NOT is_del
        AND ( ($1 <> '' AND lower(suburb) = lower($1)) OR ($3::text IS NOT NULL AND postcode = $3) OR ($1 <> '' AND lower(country) = lower($1)) )
        AND ($2::text IS NULL OR upper(state) = upper($2))`,
    [/^\d{4}$/.test(place) ? '' : place, state, postcode],
  );
  if (r && r.n > 0 && r.lat != null) return { lat: Number(r.lat), lng: Number(r.lng), label: t, matched: r.n };
  return null;
}

export async function searchProfiles(opts, { admin = false } = {}) {
  const params = [];
  const P = (v) => { params.push(v); return `$${params.length}`; };
  const where = [];
  if (!admin) where.push('NOT p.is_del', 'p.is_pub', 'NOT p.is_hld');
  else if (opts.status === 'deleted') where.push('p.is_del');
  else if (opts.status === 'held') where.push('p.is_hld AND NOT p.is_del');
  else if (opts.status === 'unpublished') where.push('NOT p.is_pub AND NOT p.is_del');
  else if (opts.status !== 'all') where.push('NOT p.is_del');

  const types = (Array.isArray(opts.types) ? opts.types : String(opts.types || opts.type || '').split(',')).filter((t) => TYPE_KEYS.includes(t));
  if (types.length) where.push(`p.type = ANY(${P(types)}::text[])`);

  let rank = '0';
  const kw = String(opts.q || '').trim().slice(0, 200);
  if (kw) {
    const tq = P(kw);
    const like = P(`%${kw.replace(/[%_]/g, '')}%`);
    where.push(`(p.search @@ websearch_to_tsquery('english', ${tq}) OR p.name ILIKE ${like} OR s.name ILIKE ${like} OR p.primary_practice ILIKE ${like})`);
    rank = `(ts_rank(p.search, websearch_to_tsquery('english', ${tq})) + CASE WHEN p.name ILIKE ${like} THEN 1 ELSE 0 END + CASE WHEN s.name ILIKE ${like} THEN 0.5 ELSE 0 END)`;
  }
  if (opts.specialty_id) {
    const sp = P(Number(opts.specialty_id));
    where.push(`(p.specialty_id = ${sp} OR EXISTS (SELECT 1 FROM profile_specialties ps WHERE ps.profile_id=p.id AND ps.specialty_id=${sp}))`);
  }
  if (opts.condition_id) where.push(`EXISTS (SELECT 1 FROM profile_conditions pc WHERE pc.profile_id=p.id AND pc.condition_id=${P(Number(opts.condition_id))})`);
  if (opts.gender) where.push(`lower(p.gender) = lower(${P(opts.gender)})`);
  if (opts.accepting === 'true' || opts.accepting === true) where.push('p.accepting_new_patients');
  if (opts.telehealth === 'true' || opts.telehealth === true) where.push('p.telehealth');
  if (opts.verified === 'true') where.push('p.is_verified');
  if (opts.min_rating) where.push(`p.rating_avg >= ${P(Number(opts.min_rating))}`);
  if (opts.country) where.push(`lower(p.country) = lower(${P(opts.country)})`);
  if (opts.language) where.push(`p.details->'languages' ? ${P(opts.language)}`);
  if (opts.claimed === 'true') where.push('p.claimed_by IS NOT NULL');
  if (opts.sample === 'false') where.push('NOT p.is_sample');

  let lat = opts.lat !== undefined && opts.lat !== '' ? Number(opts.lat) : null;
  let lng = opts.lng !== undefined && opts.lng !== '' ? Number(opts.lng) : null;
  let place = null;
  if ((lat == null || lng == null) && opts.location) {
    place = await resolvePlace(opts.location);
    if (place) { lat = place.lat; lng = place.lng; }
    else {
      const l = P(`%${String(opts.location).trim()}%`);
      where.push(`(p.suburb ILIKE ${l} OR p.state ILIKE ${l} OR p.postcode ILIKE ${l} OR p.country ILIKE ${l} OR p.street ILIKE ${l})`);
    }
  }
  let distSel = 'NULL::float AS distance';
  const haveGeo = Number.isFinite(lat) && Number.isFinite(lng) && lat != null && lng != null;
  // A suburb search uses the distance radius, so listings just over a state border still show.
  if (opts.state && !haveGeo) where.push(`upper(p.state) = upper(${P(opts.state)})`);
  if (haveGeo) {
    const d = DIST(P(lat), P(lng));
    distSel = `CASE WHEN p.lat IS NULL THEN NULL ELSE ${d} END AS distance`;
    const radius = Number(opts.radius || (place ? 25 : 0));
    if (radius > 0) where.push(`p.lat IS NOT NULL AND ${d} <= ${P(radius)}`);
  }

  const sorts = {
    relevance: `p.priority DESC, rank DESC, ${haveGeo ? 'distance ASC NULLS LAST,' : ''} p.rating_avg DESC, p.rating_count DESC, p.name ASC`,
    rating: 'p.rating_avg DESC, p.rating_count DESC, p.name ASC',
    reviews: 'p.rating_count DESC, p.rating_avg DESC',
    distance: haveGeo ? 'distance ASC NULLS LAST, p.priority DESC' : 'p.name ASC',
    name: 'p.name ASC',
    newest: 'p.created_at DESC',
  };
  const order = sorts[opts.sort] || sorts.relevance;
  const pageSize = Math.min(Math.max(Number(opts.page_size) || 20, 1), admin ? 500 : 100);
  const page = Math.max(Number(opts.page) || 1, 1);
  const w = where.length ? `WHERE ${where.join(' AND ')}` : '';

  const sql = `
    SELECT p.id, p.type, p.name, p.gender, p.primary_practice, p.summary, p.photo_url, p.phone, p.website,
           p.building, p.unit_number, p.street_number, p.street, p.suburb, p.state, p.postcode, p.country, p.lat, p.lng,
           p.accepting_new_patients, p.telehealth, p.is_verified, p.plan, p.claimed_by IS NOT NULL AS is_claimed,
           p.rating_avg, p.rating_count, p.call_for_action_title, p.call_for_action_url, p.is_sample,
           p.is_pub, p.is_hld, p.is_del, p.priority, p.created_at, p.updated_at,
           s.name AS specialty, ${rank} AS rank, ${distSel},
           count(*) OVER() AS total
      FROM profiles p LEFT JOIN specialties s ON s.id = p.specialty_id
      ${w}
     ORDER BY ${order}
     LIMIT ${pageSize} OFFSET ${(page - 1) * pageSize}`;
  const rows = await db.many(sql, params);
  return {
    total: rows[0]?.total || 0,
    page, pageSize,
    center: haveGeo ? { lat, lng, label: place?.label || (opts.place ? String(opts.place).slice(0, 80) : null) } : null,
    items: rows.map(({ total, rank: _r, ...r }) => ({ ...r, address: addressLine(r), distance: r.distance == null ? null : Math.round(r.distance * 10) / 10 })),
  };
}

export async function getProfile(id, { includePrivate = false, includeHidden = false } = {}) {
  const p = await db.one(
    `SELECT p.*, s.name AS specialty FROM profiles p LEFT JOIN specialties s ON s.id=p.specialty_id WHERE p.id=$1`, [id]);
  if (!p) return null;
  if (!includeHidden && (p.is_del || !p.is_pub || p.is_hld)) return null;
  const [others, conds, links, hours, images] = await Promise.all([
    db.many('SELECT s.id, s.name FROM profile_specialties ps JOIN specialties s ON s.id=ps.specialty_id WHERE ps.profile_id=$1 ORDER BY s.name', [id]),
    db.many('SELECT c.id, c.name, c.kind FROM profile_conditions pc JOIN conditions c ON c.id=pc.condition_id WHERE pc.profile_id=$1 ORDER BY c.kind, c.name', [id]),
    db.many(`SELECT o.id, o.type, o.name, o.suburb, o.state, o.rating_avg, o.rating_count, s.name AS specialty
               FROM profile_links l JOIN profiles o ON o.id = CASE WHEN l.a_id=$1 THEN l.b_id ELSE l.a_id END
               LEFT JOIN specialties s ON s.id=o.specialty_id
              WHERE (l.a_id=$1 OR l.b_id=$1) AND NOT o.is_del AND o.is_pub AND NOT o.is_hld ORDER BY o.name`, [id]),
    db.many('SELECT weekday, start_time, end_time, is_holiday FROM working_hours WHERE profile_id=$1 ORDER BY weekday', [id]),
    db.many('SELECT id, filename, is_photo FROM profile_images WHERE profile_id=$1 ORDER BY id', [id]),
  ]);
  const details = { ...(p.details || {}) };
  if (!includePrivate) {
    for (const fd of DETAIL_FIELDS[p.type]) if (fd.private) delete details[fd.key];
  }
  const { search_doc, search, claimed_by, created_by, ...rest } = p;
  return {
    ...rest,
    details,
    is_claimed: !!claimed_by,
    claimed_by: includePrivate ? claimed_by : undefined,
    address: addressLine(p),
    other_specialties: others,
    conditions: conds,
    linked: links,
    hours,
    images: images.map((i) => ({ ...i, url: `/api/v1/images/${i.id}` })),
  };
}

export async function locationSuggestions(q) {
  const t = String(q || '').trim();
  if (t.length < 2) return [];
  return db.many(
    `SELECT suburb, state, postcode, country, count(*)::int AS n FROM profiles
      WHERE NOT is_del AND is_pub AND suburb IS NOT NULL AND (suburb ILIKE $1 OR postcode LIKE $2)
      GROUP BY suburb, state, postcode, country ORDER BY n DESC, suburb LIMIT 10`,
    [`${t}%`, `${t}%`],
  );
}

export async function nameSuggestions(q, type) {
  const t = String(q || '').trim();
  if (t.length < 2) return [];
  const like = `%${t.replace(/[%_]/g, '')}%`;
  const [profiles, specs] = await Promise.all([
    db.many(`SELECT id, type, name, suburb, state FROM profiles WHERE NOT is_del AND is_pub AND NOT is_hld AND name ILIKE $1 ${type ? 'AND type=$2' : ''} ORDER BY priority DESC, rating_count DESC LIMIT 8`, type ? [like, type] : [like]),
    db.many(`SELECT id, name FROM specialties WHERE NOT is_del AND is_pub AND name ILIKE $1 ORDER BY name LIMIT 5`, [like]),
  ]);
  return { profiles, specialties: specs };
}
