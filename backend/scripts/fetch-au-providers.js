#!/usr/bin/env node
// Gathers real Australian health providers from OpenStreetMap (Overpass API),
// maps them to Askmedi listing types and writes import-ready CSVs. With --load
// it also imports them straight into the Askmedi database.
//
// Data licence: OpenStreetMap data is (c) OpenStreetMap contributors, available
// under the Open Database Licence (ODbL). Showing it on the site requires the
// attribution "(c) OpenStreetMap contributors" with a link to
// https://www.openstreetmap.org/copyright (the site footer is a good place).
//
// Usage (from the backend folder):
//   node scripts/fetch-au-providers.js                      all states, CSVs only
//   node scripts/fetch-au-providers.js --states NSW,VIC     selected states
//   node scripts/fetch-au-providers.js --max 2000           cap per type
//   node scripts/fetch-au-providers.js --load               also import into the DB (stop the app first)
//   node scripts/fetch-au-providers.js --from-cache --load  re-use the last download, no network
//   node scripts/fetch-au-providers.js --refresh            download every area again (otherwise finished
//                                                           areas are kept, so an interrupted run resumes)
//
// Output: ../docs/data/providers/askmedi-<type>.csv and raw Overpass JSON in
// ../docs/data/providers/raw/ (used by --from-cache).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'csv-parse/sync';
import { CORE_FIELDS, DETAIL_FIELDS } from '../src/catalog.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const backend = path.resolve(here, '..');

const STATES = { NSW: 'New South Wales', VIC: 'Victoria', QLD: 'Queensland', WA: 'Western Australia', SA: 'South Australia', TAS: 'Tasmania', ACT: 'Australian Capital Territory', NT: 'Northern Territory' };
// Public Overpass servers, tried in turn. Override with OVERPASS_URL=https://... (comma-separated).
const ENDPOINTS = (process.env.OVERPASS_URL || [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
].join(',')).split(',').map((u) => u.trim()).filter(Boolean);
// Rough bounding boxes [south, west, north, east]. Each state is fetched in small tiles so no single
// query is heavy; points outside the state are dropped after the state is resolved per listing.
const BBOX = {
  NSW: [-37.6, 140.9, -28.1, 153.7], VIC: [-39.2, 140.9, -33.9, 150.0], QLD: [-29.2, 137.9, -9.1, 153.6],
  WA: [-35.2, 112.9, -13.6, 129.1], SA: [-38.1, 129.0, -25.9, 141.1], TAS: [-43.7, 143.8, -39.5, 148.5],
  ACT: [-35.95, 148.75, -35.1, 149.4], NT: [-26.1, 128.9, -10.9, 138.1],
};
const TILE = 1; // degrees; slow tiles are split into quarters automatically

// ---------- arguments ----------
function args(argv) {
  const o = { states: Object.keys(STATES), max: 0, load: false, fromCache: false, out: path.resolve(backend, '../docs/data/providers'), types: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--states') o.states = argv[++i].toUpperCase().split(',').map((s) => s.trim()).filter((s) => STATES[s]);
    else if (a === '--max') o.max = Number(argv[++i]) || 0;
    else if (a === '--load') o.load = true;
    else if (a === '--from-cache') o.fromCache = true;
    else if (a === '--refresh') o.refresh = true;
    else if (a === '--out') o.out = path.resolve(argv[++i]);
    else if (a === '--types') o.types = argv[++i].split(',').map((s) => s.trim());
    else if (a === '--help' || a === '-h') { console.log(fs.readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n').slice(1, 20).join('\n')); process.exit(0); }
  }
  return o;
}

// ---------- download ----------
function query([so, we, no, ea]) {
  const b = `(${so},${we},${no},${ea})`;
  return `[out:json][timeout:120];
(
  nwr["amenity"~"^(hospital|clinic|doctors|dentist)$"]${b};
  nwr["healthcare"~"^(hospital|clinic|centre|doctor|dentist|laboratory|sample_collection|rehabilitation|dialysis|birthing_centre|hospice|physiotherapist|alternative|podiatrist|psychotherapist|counselling|occupational_therapist|speech_therapist|audiologist|optometrist|nutrition_counselling)$"]${b};
  nwr["shop"="massage"]${b};
);
out center tags;`;
}

const WAIT = Number(process.env.OVERPASS_WAIT_SCALE ?? 1); // tests set 0
const sleep = (ms) => new Promise((r) => setTimeout(r, ms * WAIT));
const r3 = (n) => Number(n.toFixed(3));
let ep = 0;

// One request to one server. Throws on HTTP errors, timeouts and Overpass "runtime error" remarks.
async function fetchBox(box) {
  const url = ENDPOINTS[ep % ENDPOINTS.length];
  try {
    const res = await fetch(url, {
      method: 'POST', body: new URLSearchParams({ data: query(box) }),
      headers: { 'User-Agent': 'askmedi-directory-import/1.1', Accept: 'application/json' },
      signal: AbortSignal.timeout(170_000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status} from ${new URL(url).host}`);
    const json = await res.json();
    if (json.remark && /error|timed out|out of memory/i.test(json.remark)) throw new Error(`${new URL(url).host}: ${json.remark.slice(0, 120)}`);
    return json.elements || [];
  } catch (e) {
    ep++; // next attempt goes to the next server
    throw e.name === 'TimeoutError' ? new Error(`timeout from ${new URL(url).host}`) : e;
  }
}

// Downloads one tile, resuming from the tile cache. A tile that keeps failing is split into four
// smaller tiles; the smallest tiles get a few longer waits before they are reported as failed.
async function downloadTile(box, tileDir, stats, depth = 0) {
  const file = path.join(tileDir, `${box.map(r3).join('_')}.json`);
  if (fs.existsSync(file)) { stats.cached++; return JSON.parse(fs.readFileSync(file, 'utf8')); }
  const size = box[2] - box[0];
  const tries = size > 0.15 ? ENDPOINTS.length : ENDPOINTS.length * 3;
  let lastErr;
  for (let i = 0; i < tries; i++) {
    try {
      const els = await fetchBox(box);
      fs.writeFileSync(file, JSON.stringify(els));
      stats.done++;
      await sleep(1000); // be polite to the public servers
      return els;
    } catch (e) {
      lastErr = e;
      const wait = Math.min(120, 10 * (i + 1));
      console.warn(`    tile ${box.map(r3).join(',')}: ${e.message}; ${size > 0.15 && i === tries - 1 ? 'splitting it' : `retrying in ${wait}s`}`);
      if (!(size > 0.15 && i === tries - 1)) await sleep(wait * 1000);
    }
  }
  if (size > 0.15) {
    const [s, w, n, e] = box, my = (s + n) / 2, mx = (w + e) / 2;
    const out = [];
    for (const q of [[s, w, my, mx], [s, mx, my, e], [my, w, n, mx], [my, mx, n, e]]) out.push(...await downloadTile(q, tileDir, stats, depth + 1));
    return out;
  }
  stats.failed.push(box.map(r3).join(','));
  console.warn(`    tile ${box.map(r3).join(',')} failed (${lastErr?.message}); it will be retried next run.`);
  return [];
}

async function download(state, rawDir) {
  const [s, w, n, e] = BBOX[state];
  const tileDir = path.join(rawDir, 'tiles');
  fs.mkdirSync(tileDir, { recursive: true });
  const tiles = [];
  for (let y = s; y < n; y += TILE) for (let x = w; x < e; x += TILE) tiles.push([y, x, Math.min(n, y + TILE), Math.min(e, x + TILE)]);
  const stats = { done: 0, cached: 0, failed: [] };
  const byId = new Map();
  for (const [i, t] of tiles.entries()) {
    for (const el of await downloadTile(t, tileDir, stats)) byId.set(`${el.type}/${el.id}`, el);
    if ((i + 1) % 10 === 0 || i === tiles.length - 1) console.log(`  ${state}: ${i + 1}/${tiles.length} areas checked, ${byId.size} places so far`);
  }
  const elements = [...byId.values()];
  fs.writeFileSync(path.join(rawDir, `${state}.json`), JSON.stringify({ elements, failedTiles: stats.failed }));
  return { elements, failed: stats.failed };
}

// ---------- localities (fills missing suburb / postcode / state) ----------
function loadLocalities() {
  const file = path.join(backend, 'data/au_localities.csv');
  const rows = fs.existsSync(file) ? parse(fs.readFileSync(file), { columns: true, skip_empty_lines: true }) : [];
  const grid = new Map();
  const byName = new Map();
  for (const r of rows) {
    const p = { locality: r.locality, state: r.state, postcode: r.postcode, lat: Number(r.lat), lng: Number(r.lng) };
    const k = `${Math.floor(p.lat * 5)}:${Math.floor(p.lng * 5)}`;
    if (!grid.has(k)) grid.set(k, []);
    grid.get(k).push(p);
    const nk = `${p.locality.toLowerCase()}|${p.state}`;
    if (!byName.has(nk)) byName.set(nk, p);
  }
  const dist = (a, b, c, d) => {
    const R = 6371, t = Math.PI / 180;
    const x = Math.sin(((c - a) * t) / 2) ** 2 + Math.cos(a * t) * Math.cos(c * t) * Math.sin(((d - b) * t) / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(x));
  };
  return {
    nearest(lat, lng, maxKm = 15, ring = 1) {
      let best = null, bd = Infinity;
      const gy = Math.floor(lat * 5), gx = Math.floor(lng * 5);
      for (let dy = -ring; dy <= ring; dy++) for (let dx = -ring; dx <= ring; dx++) {
        for (const p of grid.get(`${gy + dy}:${gx + dx}`) || []) {
          const d = dist(lat, lng, p.lat, p.lng);
          if (d < bd) { bd = d; best = p; }
        }
      }
      return bd <= maxKm ? best : null;
    },
    byName: (name, state) => byName.get(`${String(name).toLowerCase()}|${state}`) || null,
  };
}

// ---------- mapping ----------
const SPECIALITY = {
  general: 'General Practice', family_medicine: 'General Practice', cardiology: 'Cardiology', dermatology: 'Dermatology',
  gynaecology: 'Obstetrics and Gynaecology', obstetrics: 'Obstetrics and Gynaecology', paediatrics: 'Paediatrics', pediatrics: 'Paediatrics',
  orthopaedics: 'Orthopaedic Surgery', orthopedics: 'Orthopaedic Surgery', psychiatry: 'Psychiatry', psychology: 'Psychology',
  ophthalmology: 'Ophthalmology', otolaryngology: 'Ear, Nose and Throat', gastroenterology: 'Gastroenterology', endocrinology: 'Endocrinology',
  neurology: 'Neurology', oncology: 'Oncology', urology: 'Urology', plastic_surgery: 'Plastic and Cosmetic Surgery', cosmetic_surgery: 'Plastic and Cosmetic Surgery',
  dentistry: 'Dentistry', dental: 'Dentistry', orthodontics: 'Dentistry', physiotherapy: 'Physiotherapy', emergency: 'Emergency Medicine',
  radiology: 'Radiology', diagnostic_radiology: 'Radiology', sports_medicine: 'Sports Medicine', fertility: 'IVF and Fertility', reproductive_medicine: 'IVF and Fertility',
  chiropractic: 'Chiropractic', acupuncture: 'Acupuncture', naturopathy: 'Naturopathy', ayurveda: 'Ayurveda',
  traditional_chinese_medicine: 'Traditional Chinese Medicine', osteopathy: 'Osteopathy', homeopathy: 'Homeopathy', yoga: 'Yoga Therapy',
  nutrition: 'Nutrition and Dietetics', dietetics: 'Nutrition and Dietetics', podiatry: 'Podiatry', massage: 'Massage Therapy', massage_therapy: 'Massage Therapy',
  nephrology: 'Nephrology', dialysis: 'Nephrology', rehabilitation: 'Rehabilitation Medicine', geriatrics: 'Geriatric Medicine',
  optometry: 'Optometry', audiology: 'Audiology', occupational_therapy: 'Occupational Therapy', speech_therapy: 'Speech Pathology',
  pathology: 'Pathology', palliative: 'Palliative Care', surgery: 'General Surgery', general_surgery: 'General Surgery', internal: 'Internal Medicine',
  vaccination: 'General Practice', counselling: 'Counselling', psychotherapy: 'Psychology',
};
const ALT_SPECS = new Set(['chiropractic', 'acupuncture', 'naturopathy', 'ayurveda', 'traditional_chinese_medicine', 'osteopathy', 'homeopathy', 'yoga', 'massage', 'massage_therapy', 'reflexology', 'reiki', 'herbalism', 'kinesiology']);
for (const k of ['reflexology', 'reiki', 'herbalism', 'kinesiology']) SPECIALITY[k] = k[0].toUpperCase() + k.slice(1);
SPECIALITY.herbalism = 'Herbal Medicine';

const PERSON_RE = /^(dr\.?|doctor)\s+([a-z][a-z'.-]+(?:\s+[a-z][a-z'.-]+){0,3})$/i;
const ORG_WORDS = /\b(clinic|centre|center|medical|medicine|practice|surgery|group|health|hospital|associates|partners|family|dental|care|services?|&|and)\b/i;
const STATE_NORM = Object.fromEntries([...Object.entries(STATES).flatMap(([k, v]) => [[k.toLowerCase(), k], [v.toLowerCase(), k]]), ['victoria', 'VIC'], ['qld', 'QLD'], ['tas', 'TAS']]);

function specialtiesOf(t) {
  const raw = String(t['healthcare:speciality'] || '').toLowerCase().split(/[;,]/).map((s) => s.trim().replace(/\s+/g, '_')).filter(Boolean);
  return raw;
}

function classify(t) {
  const hc = t.healthcare || '';
  const am = t.amenity || '';
  const specs = specialtiesOf(t);
  if (t.shop === 'massage') {
    if (/^(erotic|sexual|adult)$/i.test(t.massage || '') || /adult|erotic/i.test(t.name || '')) return null;
    return { type: 'alt_centre', facility_type: 'Wellness centre', specs: ['massage', ...specs] };
  }
  if (am === 'hospital' || hc === 'hospital') {
    const op = String(t['operator:type'] || '').toLowerCase();
    const ft = op === 'private' ? 'Private hospital' : (op === 'public' || op === 'government') ? 'Public hospital' : 'Public hospital';
    return { type: 'facility', facility_type: op ? ft : 'Public hospital', unknownSector: !op, specs };
  }
  if (hc === 'alternative') return { type: 'alt_centre', facility_type: 'Wellness centre', specs: specs.length ? specs : [] };
  if (hc === 'physiotherapist') return { type: 'alt_centre', facility_type: 'Allied health clinic', specs: ['physiotherapy', ...specs] };
  if (hc === 'podiatrist') return { type: 'alt_centre', facility_type: 'Allied health clinic', specs: ['podiatry', ...specs] };
  if (hc === 'nutrition_counselling') return { type: 'alt_centre', facility_type: 'Allied health clinic', specs: ['nutrition', ...specs] };
  if (specs.some((s) => ALT_SPECS.has(s)) && !['hospital', 'clinic'].includes(am)) return { type: 'alt_centre', facility_type: 'Wellness centre', specs };
  if (am === 'dentist' || hc === 'dentist') return { type: 'facility', facility_type: 'Specialist clinic', specs: ['dentistry', ...specs] };
  if (hc === 'laboratory' || hc === 'sample_collection') return { type: 'facility', facility_type: 'Pathology', specs: ['pathology', ...specs] };
  if (hc === 'rehabilitation') return { type: 'facility', facility_type: 'Rehabilitation', specs: ['rehabilitation', ...specs] };
  if (hc === 'dialysis') return { type: 'facility', facility_type: 'Specialist clinic', specs: ['dialysis', ...specs] };
  if (hc === 'birthing_centre') return { type: 'facility', facility_type: 'Specialist clinic', specs: ['obstetrics', ...specs] };
  if (hc === 'hospice') return { type: 'facility', facility_type: 'Rehabilitation', specs: ['palliative', ...specs] };
  const allied = { psychotherapist: 'psychology', counselling: 'counselling', occupational_therapist: 'occupational_therapy', speech_therapist: 'speech_therapy', audiologist: 'audiology', optometrist: 'optometry' };
  if (allied[hc]) return { type: 'facility', facility_type: 'Allied health clinic', specs: [allied[hc], ...specs] };
  if (am === 'doctors' || hc === 'doctor' || am === 'clinic' || hc === 'clinic' || hc === 'centre') {
    const nm = String(t.name || '').trim();
    const m = nm.match(PERSON_RE);
    if (m && !ORG_WORDS.test(m[2])) return { type: 'doctor', person: m[2], specs: specs.length ? specs : ['general'] };
    const general = !specs.length || specs.every((s) => ['general', 'family_medicine', 'vaccination'].includes(s));
    return { type: 'facility', facility_type: general ? 'Medical centre' : 'Specialist clinic', specs: specs.length ? specs : ['general'] };
  }
  return null;
}

const clean = (v) => (v == null ? '' : String(v).replace(/\s+/g, ' ').trim());
const firstOf = (v) => clean(String(v || '').split(';')[0]);
function phone(v) {
  const s = firstOf(v);
  if (!s) return '';
  const digits = s.replace(/[^\d+]/g, '');
  if (/^\+61\d{9}$/.test(digits)) {
    const n = digits.slice(3);
    return n.startsWith('4') ? `+61 ${n.slice(0, 3)} ${n.slice(3, 6)} ${n.slice(6)}` : n.startsWith('1') ? `+61 ${n}` : `+61 ${n[0]} ${n.slice(1, 5)} ${n.slice(5)}`;
  }
  if (/^0[2378]\d{8}$/.test(digits)) return `(${digits.slice(0, 2)}) ${digits.slice(2, 6)} ${digits.slice(6)}`;
  if (/^04\d{8}$/.test(digits)) return `${digits.slice(0, 4)} ${digits.slice(4, 7)} ${digits.slice(7)}`;
  if (/^1[38]00\d{6}$/.test(digits)) return `${digits.slice(0, 4)} ${digits.slice(4, 7)} ${digits.slice(7)}`;
  return s;
}
const title = (s) => (s && s === s.toUpperCase() && /[A-Z]{3}/.test(s) ? s.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase()) : s);

function toRow(el, cls, state, places) {
  const t = el.tags || {};
  const name = clean(t.name || t['official_name'] || t['brand']);
  if (!name) return null;
  const lat = el.lat ?? el.center?.lat;
  const lng = el.lon ?? el.center?.lon;
  if (lat == null || lng == null) return null;

  let suburb = title(clean(t['addr:suburb'] || t['addr:city'] || t['addr:place'] || t['addr:hamlet']));
  let postcode = clean(t['addr:postcode']).replace(/\D/g, '').slice(0, 4);
  let st = STATE_NORM[clean(t['addr:state']).toLowerCase()] || state;
  const near = places.nearest(lat, lng);
  if (!suburb && near) suburb = near.locality;
  if (!postcode) postcode = (suburb && places.byName(suburb, st)?.postcode) || near?.postcode || '';
  if (!t['addr:state']) { const far = near || places.nearest(lat, lng, 300, 12); if (far) st = far.state; }

  const specs = [...new Set(cls.specs.map((s) => SPECIALITY[s]).filter(Boolean))];
  const r = {
    id: `osm:${el.type}/${el.id}`,
    phone: phone(t.phone || t['contact:phone']),
    phone2: phone(t['contact:mobile'] || t.mobile),
    email: firstOf(t.email || t['contact:email']),
    website: firstOf(t.website || t['contact:website'] || t.url),
    facebook: firstOf(t['contact:facebook'] || t.facebook),
    twitter: firstOf(t['contact:twitter']),
    building: '',
    unit_number: clean(t['addr:unit']),
    level_number: clean(t['addr:floor'] || t['level']),
    street_number: clean(t['addr:housenumber']),
    street: clean(t['addr:street']),
    suburb, state: st, postcode, country: 'Australia',
    lat: Number(lat.toFixed(6)), lng: Number(lng.toFixed(6)),
    specialty: specs.join('|'),
  };
  if (r.facebook && !/^https?:/i.test(r.facebook)) r.facebook = `https://www.facebook.com/${r.facebook.replace(/^@/, '')}`;
  if (r.twitter && !/^https?:/i.test(r.twitter)) r.twitter = `https://twitter.com/${r.twitter.replace(/^@/, '')}`;
  const where = [suburb, st].filter(Boolean).join(' ');
  const hours = clean(t.opening_hours);

  if (cls.type === 'doctor') {
    const parts = cls.person.split(/\s+/);
    r.name = `Dr ${cls.person}`;
    r.first_name = parts[0];
    r.last_name = parts.length > 1 ? parts[parts.length - 1] : '';
    r.middle_name = parts.length > 2 ? parts.slice(1, -1).join(' ') : '';
    r.primary_practice = specs[0] || 'General Practice';
    r.summary = `${r.primary_practice} doctor${where ? ` in ${where}` : ''}.${hours ? ` Opening hours: ${hours}.` : ''}`;
    if (t['healthcare:language'] || t.language) r.languages = String(t['healthcare:language'] || t.language).replace(/;/g, ', ');
    return r;
  }

  r.name = name;
  r.trading_name = clean(t.brand && t.brand !== name ? t.brand : '');
  r.facility_type = cls.facility_type;
  r.primary_practice = specs[0] || '';
  const facilities = [];
  if (t.emergency === 'yes') facilities.push('Emergency department');
  if (t.wheelchair === 'yes') facilities.push('Wheelchair access');
  if (facilities.length) r.facilities = facilities.join(', ');
  if (cls.type === 'facility' && t.beds && /^\d+$/.test(t.beds)) { r.beds = t.beds; r.beds_available = 'yes'; }
  const what = cls.type === 'facility' && cls.facility_type.endsWith('hospital')
    ? (cls.unknownSector ? 'Hospital' : cls.facility_type)
    : cls.facility_type === 'Medical centre' ? 'Medical centre' : `${specs[0] || cls.facility_type}`;
  if (cls.unknownSector) r.facility_type = '';
  const extra = [];
  if (t.emergency === 'yes') extra.push('Has an emergency department.');
  if (t.operator && t.operator !== name) extra.push(`Operated by ${clean(t.operator)}.`);
  if (hours) extra.push(`Opening hours: ${hours}.`);
  if (t.description) extra.push(clean(t.description).slice(0, 400));
  r.summary = `${what}${where ? ` in ${where}` : ''}.${extra.length ? ` ${extra.join(' ')}` : ''}`;
  r.primary_services = specs.join(', ');
  return r;
}

function columnsFor(kind) {
  const person = ['doctor', 'alt_practitioner'].includes(kind);
  const core = CORE_FIELDS.filter((f) => (person ? !['trading_name', 'abn'].includes(f) : !['first_name', 'middle_name', 'last_name', 'gender', 'accepting_new_patients'].includes(f)));
  return ['id', ...core, 'specialty', 'other_specialties', 'conditions', ...DETAIL_FIELDS[kind].filter((f) => f.kind !== 'table').map((f) => f.key)];
}
function toCsv(columns, rows) {
  const esc = (v) => {
    if (v === null || v === undefined) return '';
    const s = String(v);
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return '﻿' + [columns.join(','), ...rows.map((r) => columns.map((c) => esc(r[c])).join(','))].join('\r\n') + '\r\n';
}

// Same provider mapped twice (node + building outline, or duplicates): keep the richer one.
function dedupe(rows) {
  const score = (r) => Object.values(r).filter((v) => v !== '' && v != null).length;
  const seen = new Map();
  for (const r of rows) {
    const k = `${r.name.toLowerCase().replace(/[^a-z0-9]/g, '')}|${r.lat.toFixed(3)}|${r.lng.toFixed(3)}`;
    const k2 = `${r.name.toLowerCase().replace(/[^a-z0-9]/g, '')}|${r.postcode}|${r.street_number}|${r.street.toLowerCase()}`;
    const prev = seen.get(k) || (r.street ? seen.get(k2) : null);
    if (!prev || score(r) > score(prev)) { seen.set(k, r); if (r.street) seen.set(k2, r); }
  }
  return [...new Set(seen.values())];
}

// ---------- main ----------
export async function main(argv = process.argv.slice(2)) {
  const o = args(argv);
  const rawDir = path.join(o.out, 'raw');
  if (o.refresh) fs.rmSync(path.join(rawDir, 'tiles'), { recursive: true, force: true });
  fs.mkdirSync(rawDir, { recursive: true });
  const places = loadLocalities();
  const byType = { facility: [], alt_centre: [], doctor: [] };
  const seen = new Set();
  const failedAll = [];
  for (const st of o.states) {
    let els;
    const cache = path.join(rawDir, `${st}.json`);
    if (o.fromCache) {
      if (!fs.existsSync(cache)) { console.warn(`  ${st}: no cached download at ${cache}, skipped.`); continue; }
      els = JSON.parse(fs.readFileSync(cache, 'utf8')).elements || [];
    } else {
      console.log(`Downloading ${STATES[st]} from OpenStreetMap...`);
      const d = await download(st, rawDir);
      els = d.elements;
      failedAll.push(...d.failed.map((t) => `${st} ${t}`));
    }
    let n = 0;
    for (const el of els) {
      const key = `${el.type}/${el.id}`;
      if (seen.has(key)) continue;
      const cls = classify(el.tags || {});
      if (!cls) continue;
      const row = toRow(el, cls, st, places);
      // Tiles overlap state borders: keep a place only under the state it resolves to.
      if (!row || row.state !== st) continue;
      seen.add(key);
      byType[cls.type].push(row);
      n++;
    }
    console.log(`  ${st}: ${els.length} OSM objects, ${n} usable listings`);
  }
  const files = [];
  for (const [kind, rows0] of Object.entries(byType)) {
    if (o.types && !o.types.includes(kind)) continue;
    let rows = dedupe(rows0).sort((a, b) => a.state.localeCompare(b.state) || a.suburb.localeCompare(b.suburb) || a.name.localeCompare(b.name));
    if (o.max) rows = rows.slice(0, o.max);
    const file = path.join(o.out, `askmedi-${kind}.csv`);
    fs.writeFileSync(file, toCsv(columnsFor(kind), rows));
    files.push({ kind, file, n: rows.length });
    console.log(`Wrote ${rows.length} ${kind} listings to ${file}`);
  }
  if (failedAll.length) console.warn(`\n${failedAll.length} small area(s) could not be downloaded: ${failedAll.join('; ')}.\nRun the loader again later to fill them in; finished areas are kept and not downloaded again.\n`);
  fs.writeFileSync(path.join(o.out, 'ATTRIBUTION.txt'),
    `Provider data (c) OpenStreetMap contributors, Open Database Licence (ODbL) 1.0.\nhttps://www.openstreetmap.org/copyright\nDownloaded ${new Date().toISOString()} for states: ${o.states.join(', ')}\n`);

  if (o.load) {
    const { connect, db } = await import('../src/db.js');
    const { migrate } = await import('../src/migrate.js');
    const { seedMasters } = await import('../src/seed.js');
    await connect();
    await migrate();
    await seedMasters();
    const { importCsv } = await import('../src/services/csvImport.js');
    for (const f of files) {
      if (!f.n) continue;
      console.log(`Importing ${f.n} ${f.kind} listings...`);
      const r = await importCsv(f.kind, fs.readFileSync(f.file), { maxRows: 200000 });
      console.log(`  inserted ${r.inserted}, updated ${r.updated}, skipped ${r.skipped}, errors ${r.errors.length}`);
      for (const e of r.errors.slice(0, 5)) console.log(`   row ${e.row}: ${e.error}`);
    }
    const counts = await db.many(`SELECT type, count(*)::int AS n FROM profiles WHERE NOT is_del GROUP BY type ORDER BY type`);
    console.log('Listings now in the database:', counts.map((c) => `${c.type} ${c.n}`).join(', '));
    await db.close();
  }
  return files;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => { console.error(e); process.exit(1); });
}
