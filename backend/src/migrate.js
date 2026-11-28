import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { config } from './config.js';
import { connect, db } from './db.js';

export async function migrate() {
  await db.exec(`CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
  const done = new Set((await db.many('SELECT name FROM schema_migrations')).map((r) => r.name));
  const files = fs.readdirSync(config.migrationsDir).filter((f) => f.endsWith('.sql')).sort();
  for (const f of files) {
    if (done.has(f)) continue;
    const sql = fs.readFileSync(path.join(config.migrationsDir, f), 'utf8');
    await db.exec(sql);
    await db.query('INSERT INTO schema_migrations(name) VALUES ($1)', [f]);
    console.log(`[migrate] applied ${f}`);
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  await connect();
  await migrate();
  await db.close();
}
