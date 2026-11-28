import { db } from '../db.js';
import { PLANS } from '../catalog.js';
import { audit } from './auth.js';

export async function activateClaim(claimId, { renewal = false } = {}) {
  return db.tx(async (q) => {
    const c = (await q.query('SELECT * FROM claims WHERE id=$1', [claimId])).rows[0];
    if (!c) return null;
    const plan = PLANS[c.plan];
    const months = plan.months;
    const cur = (await q.query('SELECT claimed_by, claim_expires_at FROM profiles WHERE id=$1', [c.profile_id])).rows[0];
    // A renewal extends from the current expiry if it is still in the future.
    const from = renewal && cur?.claim_expires_at && new Date(cur.claim_expires_at) > new Date() ? new Date(cur.claim_expires_at) : new Date();
    const expires = new Date(from); expires.setMonth(expires.getMonth() + months);
    await q.query(
      `UPDATE claims SET status='active', started_at=COALESCE(started_at, now()), expires_at=$2, renewed_at=CASE WHEN $3 THEN now() ELSE renewed_at END WHERE id=$1`,
      [c.id, expires, renewal],
    );
    // Any other active claim on this profile is superseded.
    await q.query(`UPDATE claims SET status='cancelled' WHERE profile_id=$1 AND id<>$2 AND status IN ('active','pending')`, [c.profile_id, c.id]);
    await q.query(
      `UPDATE profiles SET claimed_by=$2, plan=$3, priority=$4, claim_expires_at=$5, is_verified=true, updated_at=now() WHERE id=$1`,
      [c.profile_id, c.user_id, c.plan, plan.priority, expires],
    );
    await q.query(`UPDATE users SET role='owner' WHERE id=$1 AND role='user'`, [c.user_id]);
    return { ...c, status: 'active', expires_at: expires };
  });
}

export async function expireClaims() {
  const rows = await db.many(`UPDATE claims SET status='expired' WHERE status='active' AND expires_at < now() RETURNING id, profile_id`);
  for (const r of rows) {
    await db.query(`UPDATE profiles SET plan='basic', priority=0 WHERE id=$1 AND claim_expires_at < now()`, [r.profile_id]);
    await audit(null, 'claim.expired', `profile:${r.profile_id}`, { claim: r.id });
  }
  return rows.length;
}
