// Database access. Uses PostgreSQL through DATABASE_URL; without it (local
// Windows demo) it runs an embedded PostgreSQL (PGlite) stored on disk, so no
// database install is needed. Both expose query(text, params) -> { rows, rowCount }.
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';

let impl = null;

async function openPg() {
  const pg = (await import('pg')).default;
  pg.types.setTypeParser(1700, (v) => (v === null ? null : Number(v))); // NUMERIC -> number
  pg.types.setTypeParser(20, (v) => (v === null ? null : Number(v)));   // BIGINT -> number
  let ssl = false;
  if (config.dbSsl === 'true' || (config.dbSsl === 'auto' && /sslmode=require|neon\.tech/.test(config.databaseUrl))) {
    ssl = { rejectUnauthorized: false };
  }
  const pool = new pg.Pool({ connectionString: config.databaseUrl.replace(/^postgresql\+\w+:/, 'postgresql:'), max: config.dbPoolSize, ssl });
  return {
    kind: 'postgres',
    query: (text, params = []) => pool.query(text, params),
    async tx(fn) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const r = await fn({ query: (t, p = []) => client.query(t, p) });
        await client.query('COMMIT');
        return r;
      } catch (e) {
        await client.query('ROLLBACK').catch(() => {});
        throw e;
      } finally {
        client.release();
      }
    },
    exec: (sql) => pool.query(sql),
    close: () => pool.end(),
  };
}

async function openPglite() {
  const { PGlite } = await import('@electric-sql/pglite');
  const dir = process.env.PGLITE_DIR === 'memory' ? undefined : path.join(config.dataDir, 'pgdata');
  if (dir) fs.mkdirSync(dir, { recursive: true });
  const db = dir ? new PGlite(dir) : new PGlite();
  await db.waitReady;
  const norm = (r) => ({ rows: r.rows, rowCount: r.affectedRows ?? r.rows.length });
  const parse = { 1700: (v) => (v === null ? null : Number(v)), 20: (v) => (v === null ? null : Number(v)) };
  // PGlite runs one query at a time; serialise so a transaction is not interleaved with other requests.
  let chain = Promise.resolve();
  const serial = (fn) => { const p = chain.then(fn, fn); chain = p.catch(() => {}); return p; };
  return {
    kind: 'pglite',
    dir,
    query: (text, params = []) => serial(() => db.query(text, params, { parsers: parse }).then(norm)),
    tx: (fn) => serial(() => db.transaction(async (t) => fn({ query: (q, p = []) => t.query(q, p, { parsers: parse }).then(norm) }))),
    exec: (sql) => serial(() => db.exec(sql)),
    close: () => db.close(),
  };
}

export async function connect() {
  if (impl) return impl;
  impl = config.databaseUrl ? await openPg() : await openPglite();
  return impl;
}

export const db = {
  query: (t, p) => impl.query(t, p),
  tx: (fn) => impl.tx(fn),
  exec: (sql) => impl.exec(sql),
  one: async (t, p) => (await impl.query(t, p)).rows[0] || null,
  many: async (t, p) => (await impl.query(t, p)).rows,
  get kind() { return impl?.kind; },
  close: () => impl?.close(),
};
