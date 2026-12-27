import { query, queryOne } from '../../config/database';
import { decrypt, encrypt } from '../../utils/crypto';

/**
 * The Infobip account that sends SMS (iTiger). One app_settings row, kept out
 * of the generic settings API, with its key encrypted like the SSO secret.
 */
export const SMS_SETTINGS_KEY = 'sms_infobip';

export interface SmsConfig {
  base_url: string;
  api_key: string;
  sender: string;
  /** Messages in any 24 hours; each one is paid for. */
  daily_limit: number;
}

export const MAX_DAILY_LIMIT = 10_000;

/** Something the person can fix; the message is shown to them as it is. */
export class SmsInputError extends Error {}

/** The account's own address. Only Infobip's, over HTTPS, so the key never goes anywhere else. */
export function parseBaseUrl(raw: unknown): string {
  const text = typeof raw === 'string' ? raw.trim() : '';
  if (!text) throw new SmsInputError('Informe o endereço da API (Base URL) da sua conta Infobip.');
  let url: URL | null = null;
  try { url = new URL(text.includes('://') ? text : `https://${text}`); } catch { /* refused below */ }
  if (!url || url.protocol !== 'https:' || url.port || url.username || url.password || !/^([a-z0-9-]+\.)+infobip\.com$/.test(url.hostname)) {
    throw new SmsInputError('Endereço da API inválido. Ele aparece na sua conta Infobip e termina em .api.infobip.com.');
  }
  return `https://${url.hostname}`;
}

/** Digits with the country code. Without a "+", 10 or 11 digits are a Brazilian number, so 55 goes in front. */
export function parsePhone(raw: unknown): string {
  const digits = (typeof raw === 'string' ? raw : '').replace(/[\s().-]/g, '');
  if (!/^\+?\d{10,15}$/.test(digits)) throw new SmsInputError('Celular inválido. Use DDD e número, como 65 99999-1234.');
  if (digits.startsWith('+')) return digits.slice(1);
  return digits.length <= 11 ? `55${digits}` : digits;
}

/** An Infobip sender: up to 11 letters and digits, or a number. */
export function parseSender(raw: unknown): string {
  const text = typeof raw === 'string' ? raw.trim() : '';
  if (!/^(?=.*[A-Za-z])[A-Za-z0-9 ]{3,11}$/.test(text) && !/^\d{3,15}$/.test(text)) {
    throw new SmsInputError('Remetente inválido. Use até 11 letras e números, ou só números.');
  }
  return text;
}

export function parseDailyLimit(raw: unknown): number {
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 1 || n > MAX_DAILY_LIMIT) throw new SmsInputError(`O limite diário vai de 1 a ${MAX_DAILY_LIMIT}.`);
  return n;
}

export async function loadSmsConfig(): Promise<SmsConfig | null> {
  const row = await queryOne<{ value: Record<string, unknown> }>(`SELECT value FROM app_settings WHERE key = $1`, [SMS_SETTINGS_KEY]);
  const v = row?.value;
  if (!v || typeof v.api_key_encrypted !== 'string') return null;
  return { base_url: String(v.base_url), sender: String(v.sender), daily_limit: Number(v.daily_limit), api_key: decrypt(v.api_key_encrypted) };
}

export async function saveSmsConfig({ api_key, ...rest }: SmsConfig): Promise<void> {
  await query(
    `INSERT INTO app_settings (key, value, updated_at) VALUES ($1, $2, NOW())
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
    [SMS_SETTINGS_KEY, JSON.stringify({ ...rest, api_key_encrypted: encrypt(api_key) })]);
}

export const removeSmsConfig = () => query(`DELETE FROM app_settings WHERE key = $1`, [SMS_SETTINGS_KEY]);
export const smsConfigured = async (): Promise<boolean> =>
  !!(await queryOne(`SELECT 1 FROM app_settings WHERE key = $1`, [SMS_SETTINGS_KEY]));
