import { query, queryOne } from '../../config/database';
import { logSafe } from '../../utils/logSafe';
import { normalizeNumber } from '../whatsapp/config';
import { EvolutionError, requireOpen, sendText } from '../whatsapp/evolutionClient';
import { whatsAppService } from '../whatsapp/WhatsAppService';
import { besideName, howItCounts, offered } from './page';
import type { Purchase } from './purchases';
import { guestData } from './registrations';
import { supportWhatsapp, type PortalConfig } from './config';

/**
 * The code a guest bought, sent to the phone of the registration. The page
 * shows it too, and nobody's internet waits for this.
 *
 * It doesn't go through the alerts' queue, which keeps each number and text
 * for months: here only whether it was sent stays, on the purchase.
 */
const GAP_MS = 1_000;
/** Minutes to wait after each failed try; the last failure is final. */
const RETRY_MIN = [1, 5, 15, 60];
/** While the server or the phone session is down, tries don't count. */
const SETUP_RETRY_MIN = 2;

export function voucherText(c: Pick<PortalConfig, 'brand' | 'contact' | 'support_whatsapp'>, p: Pick<Purchase, 'plan' | 'code' | 'test'>): string {
  // The brand and the plan's name are typed by people; an asterisk there would break the bold.
  const plain = (text: string) => text.replace(/[*_~`]/g, '');
  const help = supportWhatsapp(c);
  return [
    ...(p.test ? ['(Venda de teste, sem dinheiro de verdade)'] : []),
    `Pagamento confirmado. Este é o seu código do Wi-Fi${c.brand ? ` ${plain(c.brand)}` : ''}:`, '', `*${p.code}*`, '',
    `${besideName(p.plan) === offered(p.plan) ? `${plain(p.plan.name)}: ` : ''}${offered(p.plan)}.`,
    howItCounts(p.plan),
    'Para entrar de novo, conecte-se ao Wi-Fi e digite o código na página de acesso.', '',
    ...(help ? [`Atendimento pelo WhatsApp: ${help.number}`, help.url] : [`Atendimento: ${c.contact}`]),
  ].join('\n');
}

interface Due { id: number; whatsapp_tries: number; code: string; plan: Purchase['plan']; test: boolean; data_encrypted: string | null; config: PortalConfig | null }

/** Take the next one, so that a crash or a second call never sends it twice in a row. */
const next = (): Promise<Due | null> => queryOne<Due>(
  `WITH due AS (
     UPDATE guest_purchases SET whatsapp_at = NOW() + INTERVAL '5 minutes'
      WHERE id = (SELECT id FROM guest_purchases WHERE whatsapp = 'waiting' AND whatsapp_at <= NOW() ORDER BY whatsapp_at LIMIT 1 FOR UPDATE SKIP LOCKED)
      RETURNING *)
   SELECT due.id, due.whatsapp_tries, due.code, due.plan, due.test, r.data_encrypted, g.config
     FROM due LEFT JOIN guest_registrations r ON r.id = due.registration_id LEFT JOIN guest_portals g ON g.id = due.portal_id`);

const finish = (id: number, state: 'sent' | 'failed'): Promise<unknown> =>
  query(`UPDATE guest_purchases SET whatsapp = $2, whatsapp_at = NOW() WHERE id = $1`, [id, state]);

async function sendDue(gapMs: number): Promise<void> {
  // A code that arrives a day late only confuses.
  await query(`UPDATE guest_purchases SET whatsapp = 'failed' WHERE whatsapp = 'waiting' AND delivered_at < NOW() - INTERVAL '1 day'`);
  if (!await queryOne(`SELECT 1 FROM guest_purchases WHERE whatsapp = 'waiting' AND whatsapp_at <= NOW()`)) return;
  const channel = await whatsAppService.channel();
  if (!channel?.enabled) return;
  for (let due = await next(); due; due = await next()) {
    // Registration deleted at the guest's request: there is no number any more.
    if (!due.data_encrypted || !due.config) { await finish(due.id, 'failed'); continue; }
    try {
      await requireOpen(channel.config);
      await sendText(channel.config, normalizeNumber(guestData({ data_encrypted: due.data_encrypted }).phone), voucherText(due.config, due));
      await finish(due.id, 'sent');
    } catch (e) {
      console.warn(`[guest-pix] WhatsApp, sale ${due.id}: ${logSafe((e as Error).message)}`);
      const setup = e instanceof EvolutionError && e.kind === 'setup';
      const wait = setup ? SETUP_RETRY_MIN : e instanceof EvolutionError && e.kind === 'temporary' ? RETRY_MIN.at(due.whatsapp_tries) : undefined;
      if (wait === undefined) await finish(due.id, 'failed');
      else {
        await query(`UPDATE guest_purchases SET whatsapp_tries = whatsapp_tries + $2, whatsapp_at = NOW() + make_interval(mins => $3) WHERE id = $1`,
          [due.id, setup ? 0 : 1, wait]);
      }
      if (setup) return;
    }
    // WhatsApp blocks accounts that send in bursts.
    await new Promise((done) => { setTimeout(done, gapMs); });
  }
}

let sending: Promise<void> | null = null;

/** Send what is waiting, one at a time. Never throws. */
export function sendVouchers(gapMs = GAP_MS): Promise<void> {
  sending ??= sendDue(gapMs)
    .catch((e) => console.error('[guest-pix] WhatsApp:', logSafe((e as Error).message)))
    .finally(() => { sending = null; });
  return sending;
}
