import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { config } from '../config.js';
import { db } from '../db.js';

const COOKIE = 'askmedi_session';
const SESSION_DAYS = 14;

export class HttpError extends Error {
  constructor(status, message, extra = {}) { super(message); this.status = status; Object.assign(this, extra); }
}

export const hashPassword = (pw) => bcrypt.hash(pw, 10);
export const checkPassword = (pw, hash) => bcrypt.compare(pw, hash);

export function validatePassword(pw) {
  if (typeof pw !== 'string' || pw.length < 8) throw new HttpError(400, 'Password must be at least 8 characters.');
  if (!/[A-Za-z]/.test(pw) || !/\d/.test(pw)) throw new HttpError(400, 'Password must contain letters and numbers.');
}

export function publicUser(u) {
  if (!u) return null;
  return { id: u.id, email: u.email, name: u.name, role: u.role, emailVerified: u.email_verified, twoFactor: u.two_factor, phone: u.phone, createdAt: u.created_at };
}

export function issueSession(res, user) {
  const token = jwt.sign({ sub: user.id, role: user.role }, config.authSecret, { expiresIn: `${SESSION_DAYS}d` });
  res.cookie(COOKIE, token, {
    httpOnly: true, sameSite: 'lax', secure: config.hosted, maxAge: SESSION_DAYS * 86400_000, path: '/',
  });
}
export function clearSession(res) { res.clearCookie(COOKIE, { path: '/' }); }

// Short-lived token used between password check and 2-factor code entry.
export const pendingToken = (userId) => jwt.sign({ sub: userId, stage: '2fa' }, config.authSecret, { expiresIn: '10m' });
export function readPending(token) {
  try { const p = jwt.verify(token, config.authSecret); return p.stage === '2fa' ? p.sub : null; } catch { return null; }
}

export async function loadUser(req, _res, next) {
  req.user = null;
  const token = req.cookies?.[COOKIE] || (req.headers.authorization || '').replace(/^Bearer /, '');
  if (token) {
    try {
      const p = jwt.verify(token, config.authSecret);
      if (!p.stage) {
        const u = await db.one('SELECT * FROM users WHERE id=$1 AND is_active', [p.sub]);
        if (u) req.user = u;
      }
    } catch { /* invalid or expired token: treat as signed out */ }
  }
  next();
}

export function requireUser(req, _res, next) {
  if (!req.user) return next(new HttpError(401, 'Please sign in.'));
  next();
}
export function requireAdmin(req, _res, next) {
  if (!req.user) return next(new HttpError(401, 'Please sign in.'));
  if (req.user.role !== 'admin') return next(new HttpError(403, 'Administrator access is required.'));
  next();
}

// One-time numeric codes for email verification, password reset and 2-factor sign-in.
export async function createCode(userId, purpose, minutes = 30) {
  const code = String(crypto.randomInt(100000, 1000000));
  await db.query('UPDATE auth_codes SET used_at=now() WHERE user_id=$1 AND purpose=$2 AND used_at IS NULL', [userId, purpose]);
  await db.query(
    `INSERT INTO auth_codes(user_id, purpose, code_hash, expires_at) VALUES ($1,$2,$3, now() + ($4 || ' minutes')::interval)`,
    [userId, purpose, crypto.createHash('sha256').update(code).digest('hex'), String(minutes)],
  );
  return code;
}
export async function useCode(userId, purpose, code) {
  const hash = crypto.createHash('sha256').update(String(code || '').trim()).digest('hex');
  const row = await db.one(
    `UPDATE auth_codes SET used_at=now() WHERE id = (
       SELECT id FROM auth_codes WHERE user_id=$1 AND purpose=$2 AND code_hash=$3 AND used_at IS NULL AND expires_at > now()
       ORDER BY id DESC LIMIT 1) RETURNING id`,
    [userId, purpose, hash],
  );
  return !!row;
}

// Profiles a user can manage: admins manage all; owners manage profiles with an active claim.
export async function canManageProfile(user, profileId) {
  if (!user) return false;
  if (user.role === 'admin') return true;
  const r = await db.one(`SELECT 1 FROM profiles WHERE id=$1 AND claimed_by=$2 AND NOT is_del`, [profileId, user.id]);
  return !!r;
}

export const DEMO_ADMIN = 'admin@askmedi.local';

/**
 * Makes sure the administrator from ADMIN_EMAIL / ADMIN_PASSWORD exists.
 * reset=true also sets its password back to ADMIN_PASSWORD (used by app-reset-admin.cmd).
 * When a different admin login is configured, the built-in demo admin is switched off.
 */
export async function ensureAdmin({ reset = false } = {}) {
  const hash = await hashPassword(config.adminPassword);
  const existing = await db.one('SELECT id FROM users WHERE email=$1', [config.adminEmail]);
  if (!existing) {
    await db.query(
      `INSERT INTO users(email, name, password_hash, role, email_verified) VALUES ($1,'Administrator',$2,'admin',true)`,
      [config.adminEmail, hash],
    );
    console.log(`[auth] created administrator ${config.adminEmail}`);
  } else if (reset) {
    await db.query(`UPDATE users SET password_hash=$2, role='admin', is_active=true WHERE id=$1`, [existing.id, hash]);
    console.log(`[auth] reset the password for administrator ${config.adminEmail}`);
  }
  if (config.adminEmail !== DEMO_ADMIN) {
    const r = await db.query(`UPDATE users SET is_active=false WHERE email=$1 AND role='admin' AND is_active`, [DEMO_ADMIN]);
    if (r.rowCount) console.log(`[auth] switched off the demo administrator ${DEMO_ADMIN}`);
  }
}

export async function audit(userId, action, target, details = {}) {
  await db.query('INSERT INTO audit_log(user_id, action, target, details) VALUES ($1,$2,$3,$4)', [userId || null, action, target || null, JSON.stringify(details)]).catch(() => {});
}
