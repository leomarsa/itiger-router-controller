/**
 * Six-digit codes sent to a person's phone, by SMS or WhatsApp (iTiger): to
 * confirm the phone, to recover a forgotten password, or as second factor.
 *
 * One phone does one job. If it both recovered the password and gave the
 * second factor, whoever held the SIM card would get in knowing nothing.
 *
 * Kept in Postgres so the limits hold while Redis is down.
 */
import { createHash, createHmac, randomInt, timingSafeEqual } from 'crypto';
import type { PoolClient } from 'pg';
import { query, queryOne, transaction } from '../config/database';
import { jwtSigningSecret } from '../utils/secrets';
import { companyLanguage, type Language } from '../utils/language';
import { codeStatus } from './codeStatus';
import { smsConfigured } from './sms/config';
import { sendSmsNow } from './sms/smsService';
import { requireOpen, sendText } from './whatsapp/evolutionClient';
import { whatsAppService } from './whatsapp/WhatsAppService';

export type CodeChannel = 'sms' | 'whatsapp';
export type CodePurpose = 'verify' | 'recover' | 'login';
export type CodeUse = 'recovery' | '2fa';
export const isChannel = (v: unknown): v is CodeChannel => v === 'sms' || v === 'whatsapp';
export const isUse = (v: unknown): v is CodeUse => v === 'recovery' || v === '2fa';

/** Something the person is told as it is. */
export class CodeError extends Error {
  constructor(message: string, readonly kind: 'limit' | 'setup' = 'limit') { super(message); }
}

export const CODE_TRIES = 5;
const RESEND_S = 60;
const MINUTES: Record<CodePurpose, number> = { verify: 10, recover: 10, login: 5 };
/** Codes per hour and per day, for one account. They bound both the guesses and the bill. */
const LIMITS: Record<CodePurpose, [number, number]> = { verify: [5, 10], recover: [3, 6], login: [10, 30] };

export async function availableChannels(): Promise<Record<CodeChannel, boolean>> {
  const [sms, whatsapp] = await Promise.all([smsConfigured(), queryOne(`SELECT 1 FROM alert_channels WHERE type = 'evolution'`)]);
  return { sms, whatsapp: !!whatsapp };
}

const hash = (userId: number, purpose: CodePurpose, code: string) =>
  createHmac('sha256', jwtSigningSecret()).update(`phone-code:${userId}:${purpose}:${code}`).digest('hex');

/** Without accents: one of them can double the price of an SMS. */
export function codeText(purpose: CodePurpose, code: string, language: Language): string {
  const min = MINUTES[purpose];
  if (language === 'en') {
    const what = { verify: 'to confirm your phone', recover: 'to create a new password', login: 'to sign in' }[purpose];
    return `iTiger: ${code} is your code ${what}. Valid for ${min} minutes. Never share it.`;
  }
  const what = { verify: 'para confirmar o celular', recover: 'para criar uma nova senha', login: 'para entrar' }[purpose];
  return `iTiger: ${code} e o seu codigo ${what}. Vale ${min} minutos. Nao passe para ninguem.`;
}

async function deliver(purpose: CodePurpose, channel: CodeChannel, phone: string, code: string): Promise<void> {
  const text = codeText(purpose, code, await companyLanguage());
  if (channel === 'sms') return sendSmsNow(purpose, phone, text);
  const whatsapp = await whatsAppService.channel();
  if (!whatsapp) throw new CodeError('O WhatsApp não está configurado neste painel.', 'setup');
  await requireOpen(whatsapp.config);
  // Sent directly: the WhatsApp record keeps each text, and this one holds the code.
  return sendText(whatsapp.config, phone, text);
}

async function reserve(client: PoolClient, userId: number, purpose: CodePurpose, channel: CodeChannel, phone: string, code: string): Promise<string | null> {
  // One at a time per account, so requests at once can't pass the limits together.
  await client.query(`SELECT 1 FROM users WHERE id = $1 FOR UPDATE`, [userId]);
  const { rows: [c] } = await client.query<{ hour: number; day: number; fresh: boolean | null }>(
    `SELECT COUNT(*) FILTER (WHERE created_at > NOW() - INTERVAL '1 hour')::int AS hour, COUNT(*)::int AS day,
            bool_or(created_at > NOW() - make_interval(secs => $3) AND expires_at > NOW() AND used_at IS NULL AND attempts < $4
                    AND phone = $5 AND channel = $6) AS fresh
       FROM phone_codes WHERE user_id = $1 AND purpose = $2 AND created_at > NOW() - INTERVAL '1 day'`,
    [userId, purpose, RESEND_S, CODE_TRIES, phone, channel]);
  if (c.fresh) return null;
  const [hour, day] = LIMITS[purpose];
  if (c.hour >= hour || c.day >= day) throw new CodeError('Foram pedidos códigos demais. Tente de novo mais tarde.');
  await client.query(`UPDATE phone_codes SET expires_at = NOW() WHERE user_id = $1 AND purpose = $2 AND expires_at > NOW()`, [userId, purpose]);
  const { rows } = await client.query<{ id: string }>(
    `INSERT INTO phone_codes (user_id, purpose, channel, phone, code_hash, expires_at)
     VALUES ($1, $2, $3, $4, $5, NOW() + make_interval(mins => $6)) RETURNING id`,
    [userId, purpose, channel, phone, hash(userId, purpose, code), MINUTES[purpose]]);
  return rows[0].id;
}

/** Send a new code, or do nothing when one sent in the last minute is still good. The previous one stops working. */
export async function sendCode(userId: number, purpose: CodePurpose, channel: CodeChannel, phone: string): Promise<void> {
  const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
  const id = await transaction((client) => reserve(client, userId, purpose, channel, phone, code));
  if (id === null) return;
  try {
    await deliver(purpose, channel, phone, code);
  } catch (err) {
    // Never sent, so it doesn't count, and another can be asked for at once.
    await query(`DELETE FROM phone_codes WHERE id = $1`, [id]);
    throw err;
  }
  await query(`DELETE FROM phone_codes WHERE created_at < NOW() - INTERVAL '2 days'`);
}

export const OFFLINE = 'O servidor está offline e não consegue enviar o código agora.';

/** Send by the preferred channel, or by the other while that one is offline. Returns the one used. */
export async function sendCodeOnline(userId: number, purpose: CodePurpose, preferred: CodeChannel, phone: string): Promise<CodeChannel> {
  const online = await codeStatus();
  const other: CodeChannel = preferred === 'sms' ? 'whatsapp' : 'sms';
  const channel = online[preferred] ? preferred : other;
  if (!online[channel]) throw new CodeError(OFFLINE, 'setup');
  await sendCode(userId, purpose, channel, phone);
  return channel;
}

// Backup codes: what lets someone in while no code can be sent, or without the phone.
const LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const BACKUP_CODES = 8;
const backupHash = (code: string) => createHash('sha256').update(`backup-code:${code}`).digest('hex');

/** New backup codes for the account, in place of the old ones. Shown once: only their hashes are kept. */
export async function newBackupCodes(userId: number): Promise<string[]> {
  const codes = Array.from({ length: BACKUP_CODES }, () => Array.from({ length: 12 }, () => LETTERS.charAt(randomInt(LETTERS.length))).join(''));
  await query(`UPDATE users SET backup_codes = $1 WHERE id = $2`, [codes.map(backupHash), userId]);
  return codes.map((c) => c.replace(/(.{4})(?=.)/g, '$1-'));
}

/** True once for each backup code. */
export async function takeBackupCode(userId: number, code: unknown): Promise<boolean> {
  const plain = typeof code === 'string' ? code.replace(/[\s-]/g, '').toUpperCase() : '';
  if (!/^[A-Z2-9]{12}$/.test(plain)) return false;
  return !!(await queryOne(
    `UPDATE users SET backup_codes = array_remove(backup_codes, $2) WHERE id = $1 AND $2 = ANY(backup_codes) RETURNING id`, [userId, backupHash(plain)]));
}

/** The phone a right code was sent to, once per code; null for a wrong, used or expired one. */
export async function checkCode(userId: number, purpose: CodePurpose, code: unknown): Promise<{ phone: string; channel: CodeChannel } | null> {
  const digits = typeof code === 'string' ? code.replace(/\s/g, '') : '';
  if (!/^\d{6}$/.test(digits)) return null;
  // Counted before comparing, in one statement: guesses at once each use up a try.
  const row = await queryOne<{ id: string; code_hash: string }>(
    `UPDATE phone_codes SET attempts = attempts + 1
      WHERE id = (SELECT id FROM phone_codes WHERE user_id = $1 AND purpose = $2 ORDER BY id DESC LIMIT 1)
        AND attempts < $3 AND used_at IS NULL AND expires_at > NOW() RETURNING id, code_hash`, [userId, purpose, CODE_TRIES]);
  if (!row || !timingSafeEqual(Buffer.from(row.code_hash), Buffer.from(hash(userId, purpose, digits)))) return null;
  return queryOne<{ phone: string; channel: CodeChannel }>(
    `UPDATE phone_codes SET used_at = NOW() WHERE id = $1 AND used_at IS NULL RETURNING phone, channel`, [row.id]);
}

export const forgetCodes = (userId: number) => query(`UPDATE phone_codes SET expires_at = NOW() WHERE user_id = $1 AND expires_at > NOW()`, [userId]);

/** People who need this channel to sign in, with no other to send their code through. */
export async function stranded(removing: CodeChannel): Promise<number> {
  const channels = await availableChannels();
  if (channels[removing === 'sms' ? 'whatsapp' : 'sms']) return 0;
  return (await queryOne<{ n: number }>(`SELECT COUNT(*)::int AS n FROM users WHERE code_use = '2fa' AND NOT totp_enabled`))?.n ?? 0;
}
