import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { db } from '../db.js';
import { config } from '../config.js';
import {
  HttpError, hashPassword, checkPassword, validatePassword, publicUser, issueSession, clearSession,
  createCode, useCode, pendingToken, readPending, requireUser, audit,
} from '../services/auth.js';
import { sendMail, mailConfigured } from '../services/mail.js';
import { getSetting } from '../services/settings.js';

const r = Router();
const limiter = rateLimit({ windowMs: 15 * 60_000, limit: 30, standardHeaders: true, legacyHeaders: false });
const email = z.string().trim().toLowerCase().email().max(200);

async function sendCode(user, purpose) {
  const code = await createCode(user.id, purpose, purpose === '2fa' ? 10 : 60);
  const site = await getSetting('site.name');
  const what = { verify: 'confirm your email address', reset: 'reset your password', '2fa': 'finish signing in' }[purpose];
  const res = await sendMail({
    to: user.email,
    subject: `${site}: your code is ${code}`,
    text: `Hello ${user.name || ''},\n\nUse this code to ${what}: ${code}\n\nIt expires soon. If you did not ask for it, ignore this email.\n\n${site}`,
  });
  // Without SMTP (local evaluation only) the code is returned so the screens can be tried.
  return !res.delivered && !config.hosted ? code : undefined;
}

r.get('/me', (req, res) => res.json({ user: publicUser(req.user) }));

r.post('/register', limiter, async (req, res) => {
  const body = z.object({ email, password: z.string(), name: z.string().trim().min(1).max(120) }).parse(req.body);
  validatePassword(body.password);
  const exists = await db.one('SELECT id FROM users WHERE email=$1', [body.email]);
  if (exists) throw new HttpError(409, 'An account with this email already exists. Sign in or reset your password.');
  const user = await db.one(
    'INSERT INTO users(email, name, password_hash) VALUES ($1,$2,$3) RETURNING *',
    [body.email, body.name, await hashPassword(body.password)],
  );
  const devCode = await sendCode(user, 'verify');
  issueSession(res, user);
  await audit(user.id, 'user.register', `user:${user.id}`);
  res.status(201).json({ user: publicUser(user), devCode, mailConfigured: await mailConfigured() });
});

r.post('/login', limiter, async (req, res) => {
  // Sign-in takes an email, or the administrator's username when ADMIN_EMAIL is a plain name such as "admin".
  const body = z.object({ email: z.string().trim().toLowerCase().min(1).max(200), password: z.string().min(1) }).parse(req.body);
  const user = await db.one('SELECT * FROM users WHERE email=$1', [body.email]);
  if (user?.locked_until && new Date(user.locked_until) > new Date()) throw new HttpError(423, 'Too many failed attempts. Try again in 15 minutes or reset your password.');
  if (!user || !user.is_active || !(await checkPassword(body.password, user.password_hash))) {
    if (user) await db.query(`UPDATE users SET failed_logins = failed_logins + 1, locked_until = CASE WHEN failed_logins + 1 >= 5 THEN now() + interval '15 minutes' ELSE NULL END WHERE id=$1`, [user.id]);
    throw new HttpError(401, 'Email or password is not correct.');
  }
  await db.query('UPDATE users SET failed_logins=0, locked_until=NULL WHERE id=$1', [user.id]);
  if (user.two_factor) {
    const devCode = await sendCode(user, '2fa');
    return res.json({ twoFactor: true, pending: pendingToken(user.id), devCode });
  }
  await db.query('UPDATE users SET last_login_at=now() WHERE id=$1', [user.id]);
  issueSession(res, user);
  res.json({ user: publicUser(user) });
});

r.post('/login/verify', limiter, async (req, res) => {
  const { pending, code } = z.object({ pending: z.string(), code: z.string() }).parse(req.body);
  const uid = readPending(pending);
  if (!uid || !(await useCode(uid, '2fa', code))) throw new HttpError(401, 'The code is not correct or has expired.');
  const user = await db.one('UPDATE users SET last_login_at=now() WHERE id=$1 RETURNING *', [uid]);
  issueSession(res, user);
  res.json({ user: publicUser(user) });
});

r.post('/logout', (_req, res) => { clearSession(res); res.json({ ok: true }); });

r.post('/verify-email/send', requireUser, limiter, async (req, res) => {
  res.json({ ok: true, devCode: await sendCode(req.user, 'verify') });
});
r.post('/verify-email', requireUser, async (req, res) => {
  const { code } = z.object({ code: z.string() }).parse(req.body);
  if (!(await useCode(req.user.id, 'verify', code))) throw new HttpError(400, 'The code is not correct or has expired.');
  const u = await db.one('UPDATE users SET email_verified=true WHERE id=$1 RETURNING *', [req.user.id]);
  res.json({ user: publicUser(u) });
});

r.post('/forgot-password', limiter, async (req, res) => {
  const body = z.object({ email }).parse(req.body);
  const user = await db.one('SELECT * FROM users WHERE email=$1 AND is_active', [body.email]);
  let devCode;
  if (user) devCode = await sendCode(user, 'reset');
  res.json({ ok: true, devCode }); // same answer whether or not the account exists
});

r.post('/reset-password', limiter, async (req, res) => {
  const body = z.object({ email, code: z.string(), password: z.string() }).parse(req.body);
  validatePassword(body.password);
  const user = await db.one('SELECT * FROM users WHERE email=$1', [body.email]);
  if (!user || !(await useCode(user.id, 'reset', body.code))) throw new HttpError(400, 'The code is not correct or has expired.');
  await db.query('UPDATE users SET password_hash=$2, failed_logins=0, locked_until=NULL, email_verified=true WHERE id=$1', [user.id, await hashPassword(body.password)]);
  await audit(user.id, 'user.reset_password', `user:${user.id}`);
  res.json({ ok: true });
});

r.post('/change-password', requireUser, async (req, res) => {
  const body = z.object({ current: z.string(), password: z.string() }).parse(req.body);
  if (!(await checkPassword(body.current, req.user.password_hash))) throw new HttpError(400, 'Current password is not correct.');
  validatePassword(body.password);
  await db.query('UPDATE users SET password_hash=$2 WHERE id=$1', [req.user.id, await hashPassword(body.password)]);
  res.json({ ok: true });
});

r.patch('/me', requireUser, async (req, res) => {
  const body = z.object({
    name: z.string().trim().min(1).max(120).optional(),
    phone: z.string().trim().max(40).optional(),
    twoFactor: z.boolean().optional(),
  }).parse(req.body);
  if (body.twoFactor && !req.user.email_verified) throw new HttpError(400, 'Confirm your email address before turning on two-step sign-in.');
  const u = await db.one(
    `UPDATE users SET name=COALESCE($2,name), phone=COALESCE($3,phone), two_factor=COALESCE($4,two_factor) WHERE id=$1 RETURNING *`,
    [req.user.id, body.name ?? null, body.phone ?? null, body.twoFactor ?? null],
  );
  res.json({ user: publicUser(u) });
});

export default r;
