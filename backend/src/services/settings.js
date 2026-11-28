// Admin Console settings stored in the database. Secret values are encrypted
// with SETTINGS_ENCRYPTION_KEY (AES-256-GCM) and never returned to the browser.
import crypto from 'node:crypto';
import { config } from '../config.js';
import { db } from '../db.js';

const KEY = crypto.scryptSync(config.settingsKey, 'askmedi-settings', 32);

export const SETTING_DEFS = {
  'site.name':            { label: 'Site name', default: 'Askmedi' },
  'site.tagline':         { label: 'Tagline', default: 'Find, compare and rate healthcare you can trust' },
  'site.support_email':   { label: 'Support email', default: '' },
  'site.currency':        { label: 'Currency', default: 'AUD' },
  'groq.api_key':         { label: 'Groq API key', secret: true, env: 'GROQ_API_KEY' },
  'groq.model':           { label: 'Groq model', default: 'llama-3.3-70b-versatile', env: 'GROQ_MODEL' },
  'groq.enabled':         { label: 'AI features on', default: 'true' },
  'smtp.host':            { label: 'SMTP host', env: 'SMTP_HOST' },
  'smtp.port':            { label: 'SMTP port', default: '587', env: 'SMTP_PORT' },
  'smtp.user':            { label: 'SMTP user', env: 'SMTP_USER' },
  'smtp.password':        { label: 'SMTP password', secret: true, env: 'SMTP_PASSWORD' },
  'smtp.from':            { label: 'From address', env: 'SMTP_FROM' },
  'paypal.client_id':     { label: 'PayPal client ID', env: 'PAYPAL_CLIENT_ID' },
  'paypal.client_secret': { label: 'PayPal client secret', secret: true, env: 'PAYPAL_CLIENT_SECRET' },
  'paypal.mode':          { label: 'PayPal mode (sandbox or live)', default: 'sandbox', env: 'PAYPAL_MODE' },
  'plans.standard_price': { label: 'Standard plan price', default: '150' },
  'plans.premium_price':  { label: 'Premium plan price', default: '250' },
  'claims.auto_approve':  { label: 'Approve free Basic claims automatically', default: 'false' },
  'ratings.moderate':     { label: 'Hold new reviews for admin approval', default: 'false' },
  'maps.tile_url':        { label: 'Map tile URL', default: 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png' },
};

function encrypt(text) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', KEY, iv);
  const enc = Buffer.concat([c.update(text, 'utf8'), c.final()]);
  return 'enc:' + Buffer.concat([iv, c.getAuthTag(), enc]).toString('base64');
}
function decrypt(v) {
  if (!v?.startsWith('enc:')) return v;
  try {
    const b = Buffer.from(v.slice(4), 'base64');
    const d = crypto.createDecipheriv('aes-256-gcm', KEY, b.subarray(0, 12));
    d.setAuthTag(b.subarray(12, 28));
    return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8');
  } catch {
    return '';
  }
}

let cache = null;
let cacheAt = 0;
async function load() {
  if (cache && Date.now() - cacheAt < 30_000) return cache;
  const rows = await db.many('SELECT key, value FROM settings');
  cache = Object.fromEntries(rows.map((r) => [r.key, decrypt(r.value)]));
  cacheAt = Date.now();
  return cache;
}

export async function getSetting(key) {
  const all = await load();
  const def = SETTING_DEFS[key] || {};
  if (all[key] !== undefined && all[key] !== '') return all[key];
  if (def.env && process.env[def.env]) return process.env[def.env];
  return def.default ?? '';
}

export async function getSettings(keys) {
  const out = {};
  for (const k of keys) out[k] = await getSetting(k);
  return out;
}

export async function setSettings(values) {
  for (const [key, raw] of Object.entries(values)) {
    const def = SETTING_DEFS[key];
    if (!def) continue;
    const value = raw == null ? '' : String(raw);
    if (def.secret && value === '') continue; // empty secret field = keep existing
    const stored = def.secret && value !== '__clear__' ? encrypt(value) : value === '__clear__' ? '' : value;
    await db.query(
      `INSERT INTO settings(key, value, is_secret, updated_at) VALUES ($1,$2,$3,now())
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, is_secret = EXCLUDED.is_secret, updated_at = now()`,
      [key, stored, !!def.secret],
    );
  }
  cache = null;
}

// For the Admin Console: secrets shown only as "set" / "not set".
export async function settingsForAdmin() {
  const out = {};
  for (const [key, def] of Object.entries(SETTING_DEFS)) {
    const v = await getSetting(key);
    out[key] = def.secret ? { label: def.label, secret: true, isSet: !!v } : { label: def.label, value: v };
  }
  return out;
}

export async function planPrices() {
  return {
    basic: 0,
    standard: Number(await getSetting('plans.standard_price')) || 0,
    premium: Number(await getSetting('plans.premium_price')) || 0,
  };
}
