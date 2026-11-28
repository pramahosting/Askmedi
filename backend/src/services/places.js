// Places: countries, Australian states and suburbs (bundled list in data/au_localities.csv),
// nearest-suburb lookup for "use my location", and place-name resolution for search.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'csv-parse/sync';
import { db } from '../db.js';

const here = path.dirname(fileURLToPath(import.meta.url));
export const AU_STATES = [
  ['NSW', 'New South Wales'], ['VIC', 'Victoria'], ['QLD', 'Queensland'], ['WA', 'Western Australia'],
  ['SA', 'South Australia'], ['TAS', 'Tasmania'], ['ACT', 'Australian Capital Territory'], ['NT', 'Northern Territory'],
];

const ISO = 'AF AX AL DZ AS AD AO AI AQ AG AR AM AW AU AT AZ BS BH BD BB BY BE BZ BJ BM BT BO BQ BA BW BR IO BN BG BF BI CV KH CM CA KY CF TD CL CN CX CC CO KM CG CD CK CR CI HR CU CW CY CZ DK DJ DM DO EC EG SV GQ ER EE SZ ET FK FO FJ FI FR GF PF GA GM GE DE GH GI GR GL GD GP GU GT GG GN GW GY HT VA HN HK HU IS IN ID IR IQ IE IM IL IT JM JP JE JO KZ KE KI KP KR KW KG LA LV LB LS LR LY LI LT LU MO MG MW MY MV ML MT MH MQ MR MU YT MX FM MD MC MN ME MS MA MZ MM NA NR NP NL NC NZ NI NE NG NU NF MK MP NO OM PK PW PS PA PG PY PE PH PN PL PT PR QA RE RO RU RW BL SH KN LC MF PM VC WS SM ST SA SN RS SC SL SG SX SK SI SB SO ZA GS SS ES LK SD SR SJ SE CH SY TW TJ TZ TH TL TG TK TO TT TN TR TM TC TV UG UA AE GB US UY UZ VU VE VN VG VI WF EH YE ZM ZW'.split(' ');
const regionNames = new Intl.DisplayNames(['en'], { type: 'region' });
export const COUNTRIES = ISO.map((c) => regionNames.of(c)).filter(Boolean).sort((a, b) => a.localeCompare(b));

export async function loadLocalities() {
  const have = await db.one('SELECT count(*)::int AS n FROM au_localities');
  if (have.n > 0) return;
  const file = path.resolve(here, '../../data/au_localities.csv');
  if (!fs.existsSync(file)) return;
  const rows = parse(fs.readFileSync(file), { columns: true, skip_empty_lines: true });
  for (let i = 0; i < rows.length; i += 500) {
    const chunk = rows.slice(i, i + 500);
    const vals = [];
    const ph = chunk.map((r, j) => {
      vals.push(r.locality, r.state, r.postcode, Number(r.lat), Number(r.lng));
      const b = j * 5;
      return `($${b + 1},$${b + 2},$${b + 3},$${b + 4},$${b + 5})`;
    });
    await db.query(`INSERT INTO au_localities(locality, state, postcode, lat, lng) VALUES ${ph.join(',')}`, vals);
  }
  console.log(`[places] loaded ${rows.length} Australian suburbs`);
}

export async function suburbs(q, state, limit = 15) {
  const t = String(q || '').trim();
  if (t.length < 2) return [];
  const isCode = /^\d{3,4}$/.test(t);
  const params = [isCode ? `${t}%` : `${t.toLowerCase()}%`, t.toLowerCase()];
  let where = isCode ? 'postcode LIKE $1' : 'lower(locality) LIKE $1';
  if (state) { params.push(String(state).toUpperCase()); where += ` AND state = $${params.length}`; }
  return db.many(
    `SELECT locality, state, postcode, lat, lng FROM au_localities WHERE ${where}
      ORDER BY (lower(locality) = $2) DESC, length(locality), locality, postcode LIMIT ${Math.min(Number(limit) || 15, 50)}`, params);
}

export async function nearest(lat, lng) {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  for (const box of [0.05, 0.2, 1, 5]) {
    const r = await db.one(
      `SELECT locality, state, postcode, lat, lng,
              ((lat - $1) * (lat - $1) + ((lng - $2) * cos(radians($1))) * ((lng - $2) * cos(radians($1)))) AS d2
         FROM au_localities WHERE lat BETWEEN $1 - $3 AND $1 + $3 AND lng BETWEEN $2 - $3 AND $2 + $3
        ORDER BY d2 LIMIT 1`, [lat, lng, box]);
    if (r) { delete r.d2; return r; }
  }
  return null;
}

// "Parramatta", "Parramatta NSW", "Parramatta, NSW 2150", "2150"
export async function findLocality(text) {
  const t = String(text || '').trim();
  if (!t) return null;
  const m = t.match(/^(.*?)[,\s]*\b(NSW|VIC|QLD|SA|WA|TAS|NT|ACT)?\b[,\s]*(\d{4})?$/i);
  const name = (m?.[1] || '').trim();
  const state = m?.[2]?.toUpperCase() || null;
  const postcode = m?.[3] || (/^\d{4}$/.test(t) ? t : null);
  const params = [];
  const where = [];
  if (name && !/^\d{4}$/.test(name)) { params.push(name.toLowerCase()); where.push(`lower(locality) = $${params.length}`); }
  if (state) { params.push(state); where.push(`state = $${params.length}`); }
  if (postcode) { params.push(postcode); where.push(`postcode = $${params.length}`); }
  if (!where.length || (!name && !postcode)) return null;
  return db.one(`SELECT locality, state, postcode, lat, lng FROM au_localities WHERE ${where.join(' AND ')} ORDER BY postcode LIMIT 1`, params);
}
