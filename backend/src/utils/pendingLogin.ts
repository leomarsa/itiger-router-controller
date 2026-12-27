import { createHash } from 'crypto';
import { queryOne } from '../config/database';
import { unseal } from './sealed';

/**
 * What a password-accepted, code-pending login is bound to: the
 * account's session version, which a password change or "end all sessions"
 * raises, and a fingerprint of its second factor, which a new enrollment changes.
 */
export async function pendingLoginBinding(userId: number): Promise<{ sv: number; tf: string }> {
  const r = await queryOne<{ session_version: number | null; totp_secret: string | null; phone: string | null }>(
    `SELECT session_version, totp_secret, CASE WHEN code_use = '2fa' THEN code_phone END AS phone FROM users WHERE id = $1`, [userId]);
  const tf = createHash('sha256').update(`${unseal(r?.totp_secret ?? '')}|${r?.phone ?? ''}`).digest('base64url').slice(0, 16);
  return { sv: r?.session_version ?? 0, tf };
}
