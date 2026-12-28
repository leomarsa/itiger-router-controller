import { query, queryOne } from '../../config/database';
import { logSafe } from '../../utils/logSafe';
import { normalizeNumber } from '../whatsapp/config';
import { EvolutionError, requireOpen, sendText, type EvolutionServer } from '../whatsapp/evolutionClient';
import { whatsAppService } from '../whatsapp/WhatsAppService';
import { afterPayTime, deadline, duration, money } from './page';
import type { Purchase } from './purchases';
import { guestData } from './registrations';
import { supportWhatsapp, type PortalConfig } from './config';

/**
 * What a buyer gets at the phone of the registration: the Pix to pay, the code
 * once it is paid, and later one warning that it is about to end. The page
 * shows the Pix and the code too, and nobody's internet waits for this.
 *
 * It doesn't go through the alerts' queue, which keeps each number and text
 * for months: here only whether it was sent stays, on the purchase.
 */
const GAP_MS = 1_000;
const pause = (ms: number) => new Promise((done) => { setTimeout(done, ms); });
/** Minutes to wait after each failed try; the last failure is final. */
const RETRY_MIN = [1, 5, 15, 60];
/** While the server or the phone session is down, tries don't count. */
const SETUP_RETRY_MIN = 2;

/** Warn this long before the end, and not once there is too little left to be of use. */
const WARN_S = 15.5 * 60;
const TOO_LATE_S = 3 * 60;
/** Plans shorter than this would be warned about almost on arrival. */
export const SHORTEST_WARNED_MIN = 30;

type Sender = Pick<PortalConfig, 'brand' | 'contact' | 'support_whatsapp'>;

/** The messages look alike: title, who sends it, what it says, and where to ask for help. */
function message(c: Sender, test: boolean, title: string, blocks: string[][]): string {
  // The brand is typed by people; an asterisk there would break the bold.
  const brand = c.brand.replace(/[*_~`]/g, '').trim();
  const from = !brand ? 'Acesso à Internet' : /internet|wi-?fi/i.test(brand) ? brand : `${brand} · Acesso à Internet`;
  return [
    ...(test ? [['(Venda de teste, sem dinheiro de verdade)']] : []),
    [title, from], ...blocks, [`Atendimento: ${supportWhatsapp(c)?.number ?? c.contact}`],
  ].map((lines) => lines.join('\n')).join('\n\n');
}

const planLine = ({ minutes, down_mbps: down, up_mbps: up, max_devices: devices }: Purchase['plan']): string =>
  `Plano: ${[duration(minutes), down && `${down}/${up} Mbps`, devices > 1 && `${devices} aparelhos`].filter(Boolean).join(' · ')}`;

/** Goes right before a message with only the Pix code. */
export function chargeText(c: Sender & Pick<PortalConfig, 'pix_minutes' | 'pix_whatsapp'>, p: Pick<Purchase, 'plan' | 'amount_cents' | 'test'>, minutesLeft: number): string {
  return message(c, p.test, '💠 *Pagamento por Pix*', [
    [planLine(p.plan), `Valor: *${money(p.amount_cents)}*`, `Válido por ${minutesLeft} minutos`],
    ['Copie o código da próxima mensagem e cole no app do seu banco, em Pix copia e cola.'],
    [`O acesso temporário é de ${c.pix_minutes} minutos, só para você pagar. ${afterPayTime(c)}`],
  ]);
}

export function voucherText(c: Sender, p: Pick<Purchase, 'plan' | 'code' | 'test'>): string {
  const within = p.plan.use_within_minutes;
  return message(c, p.test, '✅ *Pagamento confirmado*', [
    [`Seu código: *${p.code}*`],
    [planLine(p.plan), within ? `Use em até ${deadline(within)} após o primeiro acesso.` : 'O tempo corre desde o primeiro acesso.'],
  ]);
}

/** `byDeadline`: there is time online left, but the days to use it are ending. */
export function endingText(c: Sender & { sells: boolean }, p: Pick<Purchase, 'plan' | 'test'>, secondsLeft: number, byDeadline: boolean): string {
  const left = Math.round(secondsLeft / 60);
  return message(c, p.test, '⏳ *Seu acesso está terminando*', [
    [`Restam cerca de ${left >= 13 ? 15 : left} minutos ${byDeadline ? 'do prazo para usar o' : 'do'} seu plano de ${duration(p.plan.minutes)}.`],
    ...(c.sells ? [['Para continuar conectado, escolha um novo plano na página de acesso do Wi-Fi.']] : []),
  ]);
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

interface Ending { id: number; seconds_left: number; by_deadline: boolean; plan: Purchase['plan']; test: boolean; data_encrypted: string | null; config: PortalConfig; enabled: boolean }

/**
 * The next purchase about to end. Time that counts by use is only running out
 * while someone is online, and faster with more devices; its deadline, and the
 * plans that run from the first login, end on the clock.
 */
const ending = (): Promise<Ending | null> => queryOne<Ending>(
  `SELECT t.*, COALESCE(t.deadline_left < t.balance_left, t.by_use) AS by_deadline FROM (
     SELECT p.id, p.plan, p.test, r.data_encrypted, g.config, g.enabled, v.online_seconds IS NOT NULL AS by_use, d.deadline_left, b.balance_left,
            LEAST(d.deadline_left, b.balance_left) AS seconds_left
       FROM guest_purchases p
       JOIN guest_portals g ON g.id = p.portal_id AND (g.config->>'pix_warn')::boolean
       JOIN hotspot_vouchers v ON v.device_id = p.device_id AND v.name = p.code AND v.expired_at IS NULL
       LEFT JOIN guest_registrations r ON r.id = p.registration_id
       CROSS JOIN LATERAL (SELECT EXTRACT(EPOCH FROM v.expires_at - NOW())::float8 AS deadline_left) d
       CROSS JOIN LATERAL (
         SELECT MIN(a.left_seconds) AS seconds FROM guest_accesses a JOIN guest_registrations o ON o.id = a.registration_id
          WHERE o.portal_id = p.portal_id AND a.username = p.code) l
       CROSS JOIN LATERAL (
         SELECT CASE WHEN v.online_seconds IS NOT NULL AND COUNT(*) > 0 THEN (l.seconds::float8 / COUNT(*) - EXTRACT(EPOCH FROM NOW() - MAX(c.last_seen_at)))::float8 END AS balance_left
           FROM guest_connections c JOIN guest_accesses a ON a.id = c.access_id JOIN guest_registrations o ON o.id = a.registration_id
          WHERE o.portal_id = p.portal_id AND a.username = p.code AND c.ended_at IS NULL AND c.last_seen_at > NOW() - INTERVAL '3 minutes') b
      WHERE p.warning = 'waiting' AND p.warning_at <= NOW() AND p.status = 'paid'
        AND (v.online_seconds IS NULL OR l.seconds IS NULL OR l.seconds > $2)) t
    WHERE t.seconds_left BETWEEN $2 AND $1 ORDER BY t.seconds_left LIMIT 1`, [WARN_S, TOO_LATE_S]);

/** Send one warning. False when nothing can be sent now. */
async function warn(server: EvolutionServer, e: Ending): Promise<boolean> {
  // Marked before it goes: a warning that is lost is better than one that comes twice.
  if ((await query(`UPDATE guest_purchases SET warning = 'sent' WHERE id = $1 AND warning = 'waiting' RETURNING id`, [e.id])).length === 0) return true;
  try {
    if (!e.data_encrypted) throw new Error('the registration is gone');
    await requireOpen(server);
    await sendText(server, normalizeNumber(guestData({ data_encrypted: e.data_encrypted }).phone),
      endingText({ ...e.config, sells: e.enabled && e.config.pix }, e, e.seconds_left, e.by_deadline));
    return true;
  } catch (err) {
    console.warn(`[guest-pix] WhatsApp warning, sale ${e.id}: ${logSafe((err as Error).message)}`);
    const setup = err instanceof EvolutionError && err.kind === 'setup';
    // Refused before it could go out: tried again while there is still time.
    await query(`UPDATE guest_purchases SET warning = $2, warning_at = NOW() + INTERVAL '1 minute' WHERE id = $1`, [e.id, setup ? 'waiting' : 'failed']);
    return !setup;
  }
}

interface UnpaidCharge { id: number; pix_code: string; amount_cents: number; minutes_left: number; plan: Purchase['plan']; test: boolean; data_encrypted: string; config: PortalConfig }

/** The next Pix to send, while there is still time to pay it. */
const unpaid = (): Promise<UnpaidCharge | null> => queryOne<UnpaidCharge>(
  `SELECT p.id, p.pix_code, p.amount_cents, p.plan, p.test, r.data_encrypted, g.config, ROUND(EXTRACT(EPOCH FROM p.expires_at - NOW()) / 60)::int AS minutes_left
     FROM guest_purchases p JOIN guest_portals g ON g.id = p.portal_id AND (g.config->>'pix_charge_whatsapp')::boolean JOIN guest_registrations r ON r.id = p.registration_id
    WHERE p.charge_message = 'waiting' AND p.charge_message_at <= NOW() AND p.status = 'pending' AND p.pix_code IS NOT NULL
      AND p.expires_at > NOW() + INTERVAL '5 minutes' ORDER BY p.id LIMIT 1`);

/** `stop`: nothing can be sent now, so the rest waits for the next round. */
type Step = 'idle' | 'done' | 'stop';

/** What to pay, and the Pix code in a message of its own, so that copying it takes nothing else. */
async function sendCharge(server: EvolutionServer, gapMs: number): Promise<Step> {
  const c = await unpaid();
  if (!c) return 'idle';
  if ((await query(`UPDATE guest_purchases SET charge_message = 'sent' WHERE id = $1 AND charge_message = 'waiting' RETURNING id`, [c.id])).length === 0) return 'done';
  let begun = false;
  try {
    await requireOpen(server);
    const phone = normalizeNumber(guestData(c).phone);
    await sendText(server, phone, chargeText(c.config, c, c.minutes_left));
    begun = true;
    await pause(gapMs);
    await sendText(server, phone, c.pix_code);
    return 'done';
  } catch (err) {
    console.warn(`[guest-pix] WhatsApp charge, sale ${c.id}: ${logSafe((err as Error).message)}`);
    const setup = err instanceof EvolutionError && err.kind === 'setup';
    await query(`UPDATE guest_purchases SET charge_message = $2, charge_message_at = NOW() + INTERVAL '1 minute' WHERE id = $1`, [c.id, setup && !begun ? 'waiting' : 'failed']);
    return setup ? 'stop' : 'done';
  }
}

async function sendCode(server: EvolutionServer): Promise<Step> {
  const due = await next();
  if (!due) return 'idle';
  // Registration deleted at the guest's request: there is no number any more.
  if (!due.data_encrypted || !due.config) { await finish(due.id, 'failed'); return 'done'; }
  try {
    await requireOpen(server);
    await sendText(server, normalizeNumber(guestData({ data_encrypted: due.data_encrypted }).phone), voucherText(due.config, due));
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
    if (setup) return 'stop';
  }
  return 'done';
}

async function sendWarning(server: EvolutionServer): Promise<Step> {
  const e = await ending();
  if (!e) return 'idle';
  return await warn(server, e) ? 'done' : 'stop';
}

async function sendDue(gapMs: number): Promise<void> {
  // A code that arrives a day late only confuses.
  await query(`UPDATE guest_purchases SET whatsapp = 'failed' WHERE whatsapp = 'waiting' AND delivered_at < NOW() - INTERVAL '1 day'`);
  if (!await queryOne(`SELECT 1 FROM guest_purchases WHERE whatsapp = 'waiting' AND whatsapp_at <= NOW()`) && !await unpaid() && !await ending()) return;
  const channel = await whatsAppService.channel();
  if (!channel?.enabled) return;
  for (;;) {
    // Whoever is waiting to pay comes first, then the codes.
    let step: Step = await sendCharge(channel.config, gapMs);
    if (step === 'idle') step = await sendCode(channel.config);
    if (step === 'idle') step = await sendWarning(channel.config);
    if (step !== 'done') return;
    // WhatsApp blocks accounts that send in bursts.
    await pause(gapMs);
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
