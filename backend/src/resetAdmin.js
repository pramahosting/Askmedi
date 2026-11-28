// Sets the administrator login to ADMIN_EMAIL / ADMIN_PASSWORD from .env (creating it if needed)
// and switches off the built-in demo admin. Run with app-reset-admin.cmd while Askmedi is stopped.
import { config } from './config.js';
import { connect, db } from './db.js';
import { migrate } from './migrate.js';
import { ensureAdmin } from './services/auth.js';

if (!process.env.ADMIN_PASSWORD) {
  console.error('ADMIN_PASSWORD is not set. Put ADMIN_EMAIL and ADMIN_PASSWORD in the .env file first.');
  process.exit(1);
}
await connect();
await migrate();
await ensureAdmin({ reset: true });
console.log(`Done. Sign in as "${config.adminEmail}" with the password from .env.`);
await db.close();
