// CSV bulk import for listings and masters. Accepts the new column names
// (see the downloadable templates) and the legacy Askmedi template columns
// (name_dpd, org_name_mfd, phy_suburb_mfd, longitude_mfd, ...).
import { parse } from 'csv-parse/sync';
import { db } from '../db.js';
import { CORE_FIELDS, DETAIL_FIELDS, LEGACY_CODES, TYPE_KEYS } from '../catalog.js';
import { saveProfile } from './profiles.js';

const CORE_ALIASES = {
  org_name: 'name', org_trading_name: 'trading_name', acn_abn: 'abn',
  primary_email: 'email', public_email: 'email', secondry_email: 'email2', secondary_email: 'email2',
  primary_phone: 'phone', secondry_phone: 'phone2', secondary_phone: 'phone2',
  twitter_link: 'twitter', facebook_link: 'facebook', website_link: 'website',
  building_name: 'building', shop_suite_unitnumber: 'unit_number', street_name: 'street',
  zip: 'postcode', longitude: 'lng', latitude: 'lat', photo: 'photo_url',
  site_or_service_description: 'summary', description: 'summary', telehealth_exists: 'telehealth',
  accepting_new_patients: 'accepting_new_patients',
};
const DETAIL_ALIASES = {
  awards_recognitions: 'awards', publications_research: 'publications', procedures_performs: 'procedures_performed',
  additional_services_provided: 'additional_services', after_hours_arrangements_details: 'after_hours_details',
  after_hours_arrangements_patients_to_access: 'after_hours_access', service_billing_options: 'billing_options',
  contact_phone_number: 'contact_phone', no_of_bed: 'beds', no_of_icu_bed: 'icu_beds', no_of_op_room: 'operating_rooms',
  beds_avaliablity: 'beds_available', mts_lang_capa: 'languages', mts_proc_offe: 'procedures_offered', mts_dest_coun: 'destination_countries',
  mts_treat_offe_or_done: 'treatments_done', mts_phot_vide_file_link: 'media_links', media_id1: 'media_links',
  mts_serv_inter_pati: 'services_international', mts_choi_acco_pati: 'accommodation', mts_is_hav: 'has_hospital',
  mts_visa_assi_inter_pati: 'visa_assistance', mts_trav_desk_hosp: 'travel_desk', mts_dedi_inter_desk: 'international_desk',
  mts_vide_cons_pati: 'video_consult', mts_tele_for_over_pati: 'telemedicine', mts_avai_inter_cuis: 'international_cuisine',
  mts_hote_food_with_hosp: 'hotel_food', mts_appo_book: 'appointment_booking', mts_inter_recog_collab: 'accreditation',
  mts_inter_recog_collab_details: 'accreditation_details', mts_avg_inter_pati: 'avg_international_patients', mts_pay_mod: 'payment_modes',
};

function normKey(raw) {
  let k = String(raw || '').trim().toLowerCase().replace(/^﻿/, '').replace(/\s+/g, '_');
  k = k.replace(/^details\./, '');
  k = k.replace(/_(dpd|mfd|atd|atcd|mts)$/, '');
  k = k.replace(/^(phy_|mts_mts_)/, '');
  if (k === 'loaction' || k === 'location') return 'location';
  return k;
}

export function templateColumns(kind) {
  if (kind === 'specialties') return ['name', 'group_types', 'plural'];
  if (kind === 'conditions') return ['name', 'kind', 'group_types'];
  const person = ['doctor', 'alt_practitioner'].includes(kind);
  const core = CORE_FIELDS.filter((f) => (person ? !['trading_name', 'abn'].includes(f) : !['first_name', 'middle_name', 'last_name', 'gender', 'accepting_new_patients'].includes(f)));
  return ['id', ...core, 'specialty', 'other_specialties', 'conditions', ...DETAIL_FIELDS[kind].filter((f) => f.kind !== 'table').map((f) => f.key)];
}

function parseCsv(buf) {
  let text = buf.toString('utf8');
  if (text.includes('�')) text = buf.toString('latin1');
  return parse(text, { columns: true, skip_empty_lines: true, relax_column_count: true, trim: true, bom: true });
}

const blank = (v) => v === undefined || v === null || String(v).trim() === '' || /^null$/i.test(String(v).trim());
const splitList = (v) => String(v).split(/[|;,]/).map((s) => s.trim()).filter(Boolean);

async function specialtyIds(names, type, cache) {
  const ids = [];
  for (const n of names) {
    const key = n.toLowerCase();
    if (!cache.has(key)) {
      const row = await db.one(
        `INSERT INTO specialties(name, group_types) VALUES ($1, $2) ON CONFLICT (name) DO UPDATE SET
           group_types = (SELECT array_agg(DISTINCT x) FROM unnest(specialties.group_types || EXCLUDED.group_types) x), is_del=false
         RETURNING id`, [n, [type]]);
      cache.set(key, row.id);
    }
    ids.push(cache.get(key));
  }
  return ids;
}

async function conditionIds(names, cache) {
  const ids = [];
  for (const n of names) {
    const key = n.toLowerCase();
    if (!cache.has(key)) {
      const row = await db.one(`SELECT id FROM conditions WHERE lower(name)=$1 AND NOT is_del LIMIT 1`, [key])
        || await db.one(`INSERT INTO conditions(name, kind) VALUES ($1,'C') RETURNING id`, [n]);
      cache.set(key, row.id);
    }
    ids.push(cache.get(key));
  }
  return ids;
}

export async function importCsv(kind, buffer, { userId, dryRun = false, maxRows = 50000 } = {}) {
  const rows = parseCsv(buffer);
  const result = { kind, rows: rows.length, inserted: 0, updated: 0, skipped: 0, errors: [], dryRun };
  if (rows.length > maxRows) { result.errors.push({ row: 0, error: `Too many rows (${rows.length}); the limit is ${maxRows}.` }); return result; }

  if (kind === 'specialties' || kind === 'conditions') {
    for (const [i, raw] of rows.entries()) {
      const r = Object.fromEntries(Object.entries(raw).map(([k, v]) => [normKey(k), v]));
      const name = r.name || r.name_sm || r.procedure_name;
      if (blank(name)) { result.skipped++; continue; }
      const groups = splitList(r.group_types || r.group_type || r.group_type_pcm || 'D').map((g) => LEGACY_CODES[g] || (TYPE_KEYS.includes(g) ? g : null)).filter(Boolean);
      if (dryRun) { result.inserted++; continue; }
      try {
        if (kind === 'specialties') {
          const x = await db.one(`INSERT INTO specialties(name, plural, group_types) VALUES ($1,$2,$3) ON CONFLICT (name) DO UPDATE SET group_types=EXCLUDED.group_types, plural=COALESCE(EXCLUDED.plural, specialties.plural), is_del=false RETURNING (xmax = 0) AS ins`,
            [name.trim(), r.plural || null, groups.length ? [...new Set(groups)] : ['doctor']]);
          x.ins ? result.inserted++ : result.updated++;
        } else {
          const k = String(r.kind || r.proc_or_cond_pcm || r.proc_or_cond || 'P').toUpperCase().startsWith('C') ? 'C' : 'P';
          const x = await db.one(`INSERT INTO conditions(name, kind, group_types) VALUES ($1,$2,$3) ON CONFLICT (name, kind) DO UPDATE SET group_types=EXCLUDED.group_types, is_del=false RETURNING (xmax = 0) AS ins`,
            [name.trim(), k, groups.length ? [...new Set(groups)] : TYPE_KEYS]);
          x.ins ? result.inserted++ : result.updated++;
        }
      } catch (e) { result.errors.push({ row: i + 2, error: e.message }); }
    }
    return result;
  }

  if (!TYPE_KEYS.includes(kind)) throw new Error('Unknown import type.');
  const detailKeys = new Map(DETAIL_FIELDS[kind].map((f) => [f.key, f]));
  const specCache = new Map();
  const condCache = new Map();
  for (const [i, raw] of rows.entries()) {
    const input = { details: {} };
    let specs = [];
    let others = [];
    let conds = [];
    let legacyId = null;
    let location = null;
    for (const [rk, v] of Object.entries(raw)) {
      if (blank(v)) continue;
      const k = normKey(rk);
      const val = String(v).trim();
      if (k === 'id' || k === 'id_mts') { legacyId = val; continue; }
      if (k === 'specialty' || k === 'specialties' || k === 'primary_specialty') { specs = splitList(val); continue; }
      if (k === 'other_specialties') { others = splitList(val); continue; }
      if (k === 'conditions' || k === 'procedures_conditions') { conds = splitList(val); continue; }
      if (k === 'location') { location = val; continue; }
      if (k === 'googlemap' || k === 'mail_googlemap' || k.startsWith('mail_')) continue;
      const core = CORE_ALIASES[k] || (CORE_FIELDS.includes(k) ? k : null);
      if (core) { if (input[core] === undefined) input[core] = val; continue; }
      const det = DETAIL_ALIASES[k] || (detailKeys.has(k) ? k : null);
      if (det && detailKeys.has(det)) {
        const prev = input.details[det];
        input.details[det] = prev && ['list', 'multi'].includes(detailKeys.get(det).kind) ? `${prev}, ${val}` : val;
      }
    }
    if (location && !input.suburb) input.suburb = location;
    if (blank(input.name) && blank(input.first_name) && blank(input.last_name)) { result.skipped++; continue; }
    if (dryRun) { result.inserted++; continue; }
    try {
      const specIds = await specialtyIds([...specs, ...others], kind, specCache);
      if (specIds.length) { input.specialty_id = specIds[0]; input.other_specialty_ids = specIds.slice(1); }
      if (conds.length) input.condition_ids = await conditionIds(conds, condCache);
      if (!input.primary_practice && specs[0]) input.primary_practice = specs[0];
      // Update when the same listing already exists (same type, name and postcode or suburb).
      const nm = (input.name || [input.first_name, input.middle_name, input.last_name].filter(Boolean).join(' ')).trim();
      const existing = await db.one(
        `SELECT id FROM profiles WHERE type=$1 AND lower(name)=lower($2) AND COALESCE(postcode,'')=COALESCE($3,'') AND COALESCE(lower(suburb),'')=COALESCE(lower($4),'') AND NOT is_del LIMIT 1`,
        [kind, nm, input.postcode || null, input.suburb || null]);
      await saveProfile({ id: existing?.id ?? null, type: kind, input, userId });
      existing ? result.updated++ : result.inserted++;
    } catch (e) {
      result.errors.push({ row: i + 2, error: e.message, id: legacyId });
      if (result.errors.length > 200) break;
    }
  }
  return result;
}

export function toCsv(columns, rows) {
  const esc = (v) => {
    if (v === null || v === undefined) return '';
    const s = Array.isArray(v) ? v.join('|') : typeof v === 'object' ? JSON.stringify(v) : String(v);
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [columns.join(','), ...rows.map((r) => columns.map((c) => esc(r[c])).join(','))].join('\r\n') + '\r\n';
}
