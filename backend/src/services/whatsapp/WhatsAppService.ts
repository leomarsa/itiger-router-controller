import { query, queryOne } from '../../config/database';
import { openConfig, sealConfig } from '../../utils/alertChannelSecrets';
import { readConfig, WhatsAppInputError, type WhatsAppConfig } from './config';
import { EvolutionError, requireOpen, sendText } from './evolutionClient';
import { receives, resolveRecipients, siteOf, type AlertPlace } from './recipients';
import { renderAlert, testMessage } from './messages';
import { companyLanguage, type Language } from '../../utils/language';
import { OFFLINE_EVENTS, offlineContacts, ORGANIZATION_KEY, type Organization } from '../../utils/organization';

export interface WhatsAppChannel { id: number; enabled: boolean; config: WhatsAppConfig }

interface QueuedMessage { id: string; number: string; text: string; attempts: number }

const TICK_MS = 10_000;
/** WhatsApp blocks accounts that send in bursts. */
const GAP_MS = 1_000;
const BATCH = 20;
/** Waits after each failed try; the last failure is final. */
const RETRY_SEC = [30, 60, 300, 900];
/** While the server or the phone is unreachable, messages wait without using up their tries. */
const SETUP_RETRY_SEC = 60;

async function appTimeZone(): Promise<string> {
  const row = await queryOne<{ value: unknown }>(`SELECT value FROM app_settings WHERE key = 'app_timezone'`);
  return typeof row?.value === 'string' && row.value ? row.value : 'UTC';
}

/** The coordinator and the support technician from Settings → Organization. */
export async function organizationContacts(language: Language): Promise<{ name: string; number: string }[]> {
  const row = await queryOne<{ value: Organization }>(`SELECT value FROM app_settings WHERE key = $1`, [ORGANIZATION_KEY]);
  return offlineContacts(row?.value ?? null, language);
}

const sleep = (ms: number) => new Promise((done) => { setTimeout(done, ms); });

/**
 * WhatsApp alerts. An alert is written to whatsapp_messages and sent from
 * there, because the moment devices go down is often the moment this server has
 * no internet either: the message waits and goes out when the path is back.
 */
export class WhatsAppService {
  private timer: ReturnType<typeof setInterval> | null = null;
  private sending = false;
  private stopped = false;

  constructor(private readonly gapMs = GAP_MS) {}

  start(): void {
    if (this.timer) return;
    this.stopped = false;
    this.timer = setInterval(() => this.kick(), TICK_MS);
  }

  stop(): void {
    this.stopped = true;
    if (this.timer) { clearInterval(this.timer); this.timer = null; }
  }

  kick(): void {
    this.sendDue().catch((e) => console.error('[WhatsApp] send failed:', (e as Error).message));
  }

  async channel(): Promise<WhatsAppChannel | null> {
    const row = await queryOne<{ id: number; enabled: boolean; config: Record<string, unknown> }>(
      `SELECT id, enabled, config FROM alert_channels WHERE type = 'evolution' ORDER BY id LIMIT 1`);
    return row ? { id: row.id, enabled: row.enabled, config: readConfig(openConfig('evolution', row.config)) } : null;
  }

  async save(config: WhatsAppConfig, enabled: boolean): Promise<void> {
    const sealed = JSON.stringify(sealConfig('evolution', { ...config }));
    const updated = await query(
      `UPDATE alert_channels SET config = $1, enabled = $2, updated_at = NOW()
        WHERE id = (SELECT id FROM alert_channels WHERE type = 'evolution' ORDER BY id LIMIT 1) RETURNING id`, [sealed, enabled]);
    if (updated.length === 0) {
      await query(`INSERT INTO alert_channels (name, type, enabled, config) VALUES ('WhatsApp', 'evolution', $2, $1)`, [sealed, enabled]);
    }
    // A corrected address or a reconnected phone shouldn't wait out the old delay.
    await query(`UPDATE whatsapp_messages SET next_attempt_at = NOW() WHERE status = 'queued'`);
  }

  async remove(): Promise<void> {
    await query(`DELETE FROM alert_channels WHERE type = 'evolution'`);
    await query(`UPDATE whatsapp_messages SET status = 'failed', last_error = 'O WhatsApp foi removido das configurações.' WHERE status = 'queued'`);
  }

  /**
   * Queue an alert for the recipients who follow its site, and a device going
   * offline or coming back for the organization's contacts too. False when
   * there are none. A contact who is also an active recipient gets only what
   * was chosen there, or leaving a site out would have no effect for them.
   * Which alerts come here is chosen on the rule.
   */
  async enqueue(
    rawConfig: Record<string, unknown>, eventType: string, message: string, ctx: { deviceName?: string; details?: string } & AlertPlace,
  ): Promise<boolean> {
    const config = readConfig(rawConfig);
    const language = await companyLanguage();
    const active = (await resolveRecipients(config.recipients)).filter((r) => r.enabled && r.number);
    const siteId = await siteOf(ctx);
    // Someone can be listed both as an account and by number.
    const to: { name: string; number: string }[] = active.filter((r) => receives(r, siteId))
      .filter((r, i, all) => all.findIndex((x) => x.number === r.number) === i);
    if (OFFLINE_EVENTS.has(eventType)) {
      to.push(...(await organizationContacts(language)).filter((c) => !active.some((r) => r.number === c.number)));
    }
    if (to.length === 0) return false;
    const text = renderAlert(config.templates, { eventType, message, ...ctx, at: new Date(), timeZone: await appTimeZone() }, language);
    await query(
      `INSERT INTO whatsapp_messages (event_type, device_name, recipient_name, number, text)
       SELECT $1, $2, r.name, r.number, $5 FROM unnest($3::text[], $4::text[]) AS r(name, number)`,
      [eventType, ctx.deviceName ?? null, to.map((r) => r.name), to.map((r) => r.number), text]);
    this.kick();
    return true;
  }

  /** Send a test now, past the queue, and record how it went. */
  async sendTest(number: string, recipientName: string): Promise<void> {
    const channel = await this.channel();
    if (!channel) throw new WhatsAppInputError('Salve a conexão com a Evolution API antes de testar.');
    const text = testMessage(await companyLanguage());
    let error: string | null = null;
    try {
      await requireOpen(channel.config);
      await sendText(channel.config, number, text);
    } catch (err) {
      error = (err as Error).message;
      throw err;
    } finally {
      await query(
        `INSERT INTO whatsapp_messages (event_type, recipient_name, number, text, status, attempts, last_error, sent_at)
         VALUES ('test', $1, $2, $3, $4, 1, $5, CASE WHEN $5::text IS NULL THEN NOW() END)`,
        [recipientName, number, text, error ? 'failed' : 'sent', error]);
    }
  }

  async sendDue(): Promise<void> {
    if (this.sending || this.stopped) return;
    this.sending = true;
    try {
      await query(
        `UPDATE whatsapp_messages SET status = 'failed', last_error = COALESCE(last_error || ' ', '') || 'Não foi entregue em 24 horas.'
          WHERE status = 'queued' AND created_at < NOW() - INTERVAL '24 hours'`);
      await query(`DELETE FROM whatsapp_messages WHERE status <> 'queued' AND created_at < NOW() - INTERVAL '90 days'`);
      for (;;) {
        const due = await query<QueuedMessage>(
          `SELECT id, number, text, attempts FROM whatsapp_messages
            WHERE status = 'queued' AND next_attempt_at <= NOW() ORDER BY id LIMIT $1`, [BATCH]);
        if (due.length === 0) return;
        const channel = await this.channel();
        if (!channel?.enabled) return;
        if (!(await this.sendBatch(channel.config, due))) return;
      }
    } finally {
      this.sending = false;
    }
  }

  /** False when the server or phone is unreachable, or we are stopping: the rest waits. */
  private async sendBatch(config: WhatsAppConfig, due: QueuedMessage[]): Promise<boolean> {
    try {
      await requireOpen(config);
      for (const m of due) {
        if (this.stopped) return false;
        await this.sendOne(config, m);
        await sleep(this.gapMs);
      }
      return true;
    } catch (err) {
      if (!(err instanceof EvolutionError)) throw err;
      await query(
        `UPDATE whatsapp_messages SET last_error = $1, next_attempt_at = NOW() + $2 * INTERVAL '1 second'
          WHERE status = 'queued' AND next_attempt_at <= NOW()`, [err.message, SETUP_RETRY_SEC]);
      return false;
    }
  }

  private async sendOne(config: WhatsAppConfig, m: QueuedMessage): Promise<void> {
    try {
      await sendText(config, m.number, m.text);
      await query(
        `UPDATE whatsapp_messages SET status = 'sent', attempts = attempts + 1, last_error = NULL, sent_at = NOW() WHERE id = $1`, [m.id]);
    } catch (err) {
      if (!(err instanceof EvolutionError) || err.kind === 'setup') throw err;
      const wait = err.kind === 'recipient' ? undefined : RETRY_SEC.at(m.attempts);
      await query(
        `UPDATE whatsapp_messages SET attempts = attempts + 1, last_error = $2, status = $3,
                next_attempt_at = NOW() + $4 * INTERVAL '1 second' WHERE id = $1`,
        [m.id, err.message, wait === undefined ? 'failed' : 'queued', wait ?? 0]);
    }
  }
}

export const whatsAppService = new WhatsAppService();
