import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

import fs from 'node:fs';

const here = path.dirname(fileURLToPath(import.meta.url));

// Minimal .env loader (repository root .env, then backend/.env). Real environment variables win.
for (const file of [path.resolve(here, '../../.env'), path.resolve(here, '../.env')]) {
  if (!fs.existsSync(file)) continue;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (!m || line.trim().startsWith('#')) continue;
    const v = m[2].replace(/^(['"])(.*)\1$/, '$2');
    if (process.env[m[1]] === undefined) process.env[m[1]] = v;
  }
}
const bool = (v, d = false) => (v === undefined || v === '' ? d : /^(1|true|yes|on)$/i.test(v));

const hosted = bool(process.env.HOSTED);
const defaultDataDir = process.platform === 'win32'
  ? path.join(process.env.LOCALAPPDATA || os.homedir(), 'Askmedi', 'data')
  : path.join(os.homedir(), '.askmedi', 'data');

export const config = {
  hosted,
  env: process.env.APP_ENV || (hosted ? 'production' : 'development'),
  port: Number(process.env.PORT || 8000),
  databaseUrl: process.env.DATABASE_URL || '',
  dbPoolSize: Number(process.env.DB_POOL_SIZE || 5),
  dbSsl: process.env.DB_SSL || 'auto',
  dataDir: process.env.ASKMEDI_DATA_DIR || defaultDataDir,
  webDir: process.env.WEB_DIR || path.resolve(here, '../../frontend/dist'),
  frontendOrigin: (process.env.FRONTEND_ORIGIN || 'http://127.0.0.1:5173').replace(/\/$/, ''),
  authSecret: process.env.AUTH_SECRET || 'local-dev-secret-change-me-local-dev-secret',
  adminEmail: (process.env.ADMIN_EMAIL || 'admin@askmedi.local').toLowerCase(),
  adminPassword: process.env.ADMIN_PASSWORD || 'admin12345',
  settingsKey: process.env.SETTINGS_ENCRYPTION_KEY || 'local-settings-key',
  loadSampleData: bool(process.env.LOAD_SAMPLE_DATA, !hosted),
  groqApiKey: process.env.GROQ_API_KEY || '',
  groqModel: process.env.GROQ_MODEL || 'llama-3.3-70b-versatile',
  migrationsDir: path.resolve(here, '../migrations'),
};

export function validateHostedConfig() {
  if (!config.hosted) return [];
  const problems = [];
  if (!config.databaseUrl) problems.push('DATABASE_URL is required when HOSTED=true.');
  if (config.authSecret.length < 40 || config.authSecret.startsWith('local-dev')) problems.push('AUTH_SECRET must be a random string of 40+ characters.');
  if (config.adminPassword === 'admin12345' || config.adminPassword.length < 8 || !/[A-Za-z]/.test(config.adminPassword) || !/\d/.test(config.adminPassword)) problems.push('ADMIN_PASSWORD must be set to 8+ characters with letters and numbers (not the demo password).');
  if (config.settingsKey === 'local-settings-key') problems.push('SETTINGS_ENCRYPTION_KEY must be set.');
  if (/localhost|127\.0\.0\.1/.test(config.frontendOrigin)) problems.push('FRONTEND_ORIGIN must be your public https address.');
  return problems;
}
