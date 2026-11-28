import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import compression from 'compression';
import cookieParser from 'cookie-parser';
import { ZodError } from 'zod';
import { config, validateHostedConfig } from './config.js';
import { connect, db } from './db.js';
import { migrate } from './migrate.js';
import { seedMasters, seedSamples } from './seed.js';
import { loadUser, ensureAdmin, HttpError } from './services/auth.js';
import { expireClaims } from './services/claims.js';
import { loadLocalities } from './services/places.js';
import authRoutes from './routes/auth.js';
import publicRoutes from './routes/public.js';
import ownerRoutes from './routes/owner.js';
import adminRoutes from './routes/admin.js';
import aiRoutes from './routes/ai.js';

export async function createApp() {
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(compression());
  app.use(express.json({ limit: '2mb' }));
  app.use(cookieParser());
  app.use((req, res, next) => {
    res.set('X-Content-Type-Options', 'nosniff').set('Referrer-Policy', 'strict-origin-when-cross-origin').set('X-Frame-Options', 'SAMEORIGIN');
    next();
  });

  // Health check: no database query, so probes do not keep a serverless database awake.
  app.get('/api/v1/health', async (req, res) => {
    if (req.query.deep) {
      try { await db.query('SELECT 1'); } catch (e) { return res.status(503).json({ ok: false, database: 'unavailable', error: e.message }); }
    }
    res.json({ ok: true, database: db.kind, env: config.env });
  });

  const api = express.Router();
  api.use(loadUser);
  // Same-origin protection for cookie-authenticated writes.
  api.use((req, _res, next) => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
    const origin = req.get('origin');
    if (!origin) return next();
    const host = req.get('x-forwarded-host') || req.get('host');
    try {
      const o = new URL(origin);
      if (o.host === host || origin === config.frontendOrigin) return next();
    } catch { /* fall through */ }
    next(new HttpError(403, 'Cross-site request blocked.'));
  });
  api.use('/auth', authRoutes);
  api.use('/ai', aiRoutes);
  api.use('/my', ownerRoutes);
  api.use('/admin', adminRoutes);
  api.use('/', publicRoutes);
  api.use((_req, _res, next) => next(new HttpError(404, 'Not found.')));
  app.use('/api/v1', api);

  // Built React app (production / Docker). In development Vite serves it.
  if (fs.existsSync(path.join(config.webDir, 'index.html'))) {
    app.use(express.static(config.webDir, { index: false, maxAge: '1h' }));
    app.get(/^\/(?!api\/).*/, (_req, res) => res.sendFile(path.join(config.webDir, 'index.html')));
  }

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, _next) => {
    if (err instanceof ZodError) {
      const first = err.issues[0];
      return res.status(400).json({ error: `${first.path.join('.') || 'input'}: ${first.message}` });
    }
    if (err?.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid JSON.' });
    if (err?.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ error: 'The file is too large.' });
    const status = err.status || 500;
    if (status >= 500 && !(err instanceof HttpError)) console.error(`[error] ${req.method} ${req.originalUrl}`, err);
    // Groq / LangChain errors: give a readable message.
    let message = status >= 500 && !(err instanceof HttpError) ? 'Something went wrong. Please try again.' : err.message;
    if (/groq|api key|401.*invalid/i.test(String(err.message)) && !(err instanceof HttpError)) message = 'The AI service rejected the request. An administrator should check the Groq key in Admin Console.';
    res.status(status).json({ error: message });
  });
  return app;
}

export async function start() {
  const problems = validateHostedConfig();
  if (problems.length) {
    console.error('Askmedi will not start in HOSTED mode until these are fixed:\n - ' + problems.join('\n - '));
    process.exit(1);
  }
  await connect();
  console.log(`[db] using ${db.kind}${db.kind === 'pglite' ? ` (embedded, data in ${path.join(config.dataDir, 'pgdata')})` : ''}`);
  await migrate();
  await loadLocalities();
  await seedMasters();
  await ensureAdmin();
  await seedSamples();
  const app = await createApp();
  const server = app.listen(config.port, '0.0.0.0', () => console.log(`[api] Askmedi listening on http://127.0.0.1:${config.port}`));
  const sweep = () => expireClaims().catch((e) => console.error('[claims] expiry sweep failed', e.message));
  sweep();
  const timer = setInterval(sweep, 60 * 60_000);
  const stop = async () => { clearInterval(timer); server.close(); await db.close().catch(() => {}); process.exit(0); };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  return server;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  start().catch((e) => { console.error(e); process.exit(1); });
}
