import { query, queryOne } from '../../config/database';
import { loadSmsConfig, SmsInputError } from './config';
import { deliveryReport, sendSms, SmsError } from './infobipClient';

export type SmsKind = 'test' | 'verify' | 'recover' | 'login';

/** Shown in the record: enough to tell numbers apart, not to use them. */
export const maskPhone = (phone: string): string => `${phone.slice(0, 4)}•••••${phone.slice(-4)}`;

/**
 * Send one SMS now and record how it went. No queue: a code that arrives late
 * is useless. The text isn't recorded, because it holds the code.
 */
export async function sendSmsNow(kind: SmsKind, phone: string, text: string): Promise<void> {
  const config = await loadSmsConfig();
  if (!config) throw new SmsInputError('Salve a conexão com a Infobip primeiro.');
  const used = await queryOne<{ n: number }>(
    `SELECT COUNT(*)::int AS n FROM sms_messages WHERE status <> 'failed' AND created_at > NOW() - INTERVAL '24 hours'`);
  if ((used?.n ?? 0) >= config.daily_limit) throw new SmsError('O limite diário de SMS foi atingido.');

  let id: string | null = null;
  let error: string | null;
  try {
    const sent = await sendSms(config, phone, text);
    id = sent.id;
    error = sent.status.error;
  } catch (err) {
    error = (err as Error).message;
  }
  await query(
    `INSERT INTO sms_messages (kind, phone, status, provider_id, last_error) VALUES ($1, $2, $3, $4, $5)`,
    [kind, maskPhone(phone), error ? 'failed' : 'sent', id, error]);
  await query(`DELETE FROM sms_messages WHERE created_at < NOW() - INTERVAL '90 days'`);
  if (error) throw new SmsError(error);
}

/** Ask Infobip about the messages still without an outcome. Failing to ask changes nothing. */
export async function refreshDeliveries(): Promise<void> {
  const config = await loadSmsConfig();
  if (!config) return;
  const open = await query<{ id: string; provider_id: string }>(
    `SELECT id, provider_id FROM sms_messages
      WHERE status = 'sent' AND provider_id IS NOT NULL AND created_at > NOW() - INTERVAL '48 hours' ORDER BY id DESC LIMIT 10`);
  await Promise.all(open.map(async (m) => {
    const report = await deliveryReport(config, m.provider_id).catch(() => null);
    if (report && report.state !== 'sent') {
      await query(`UPDATE sms_messages SET status = $1, last_error = $2 WHERE id = $3`, [report.state, report.error, m.id]);
    }
  }));
}
