import { createHash, randomBytes } from 'crypto';
import { query, queryOne } from '../../config/database';
import { countHit } from '../../middleware/rateLimitRedis';
import { logSafe } from '../../utils/logSafe';
import { generateCode } from '../../utils/voucherCodes';
import { listPlans, type Plan } from '../hotspotPlans';
import { gatewayAccount } from '../payments/gateways';
import { chargeState, createCharge, PIX_MINUTES, SELLS } from '../payments/pix';
import { PaymentError } from '../payments/providers';
import { BOUGHT, createLogin, createShortLogin, letIn, loginUrl, onRouter, recordAccess, routerOf } from './access';
import { PortalError } from './config';
import { guestData, type GuestData } from './registrations';
import { openPortal, textOf, type Portal } from './store';
import { explainsTime } from './texts';
import { sendVouchers, SHORTEST_WARNED_MIN } from './voucherMessage';

/**
 * Buying a plan by Pix: a charge, a few minutes online to open the bank's app,
 * and, once the gateway says it is paid, a voucher code on the router.
 *
 * The gateway is asked while the page is open and by the poller after that, so
 * a guest who closes the page still gets what was paid for.
 */
export type SoldPlan = Pick<Plan, 'name' | 'minutes' | 'down_mbps' | 'up_mbps' | 'max_devices'>
  // Absent on what was sold before plans had it: those run from the first login.
  & Partial<Pick<Plan, 'use_within_minutes'>>;
export interface Purchase {
  id: number; public_id: string; portal_id: number | null; device_id: number | null; registration_id: number | null; gateway_id: number | null;
  test: boolean; plan: SoldPlan; amount_cents: number; status: 'pending' | 'paid' | 'expired' | 'failed';
  external_id: string | null; pix_code: string | null; link: string; mac: string | null; code: string | null;
  created_at: Date; expires_at: Date; paid_at: Date | null; delivered_at: Date | null;
  whatsapp: 'waiting' | 'sent' | 'failed' | null;
  /** The Pix to pay, by WhatsApp; `off`, `unseen` and `limit` say why it didn't go. */
  charge_message: 'waiting' | 'sent' | 'failed' | 'off' | 'unseen' | 'limit' | null;
  /** The message that it is about to end. */
  warning: 'waiting' | 'sent' | 'failed' | null;
}

export async function plansOf(portal: Portal): Promise<Plan[]> {
  if (!portal.config.pix || !portal.config.gateway_id) return [];
  const account = await gatewayAccount(portal.config.gateway_id);
  if (account?.provider !== SELLS) return [];
  const plans = (await listPlans()).filter((p) => p.active && (p.all_routers || p.device_ids.includes(portal.device_id)));
  // The terms guests accept here must already say how that time counts.
  const explained = !plans.some((p) => p.use_within_minutes) || explainsTime((await textOf(portal.text_id))?.terms);
  return explained ? plans : plans.filter((p) => !p.use_within_minutes);
}

export const purchaseOf = (portal: Portal, publicId: string): Promise<Purchase | null> =>
  queryOne<Purchase>(`SELECT * FROM guest_purchases WHERE public_id = $1 AND portal_id = $2`, [publicId, portal.id]);

/** What this person bought and can still use, or is still paying. */
export const openPurchaseOf = (registrationId: number): Promise<Purchase | null> => queryOne<Purchase>(
  `SELECT p.* FROM guest_purchases p LEFT JOIN hotspot_vouchers v ON v.device_id = p.device_id AND v.name = p.code
    WHERE p.registration_id = $1 AND ((p.status = 'pending' AND p.pix_code IS NOT NULL AND p.expires_at > NOW())
       OR (p.status = 'paid' AND (p.delivered_at IS NULL OR (v.id IS NOT NULL AND v.expired_at IS NULL AND (v.expires_at IS NULL OR v.expires_at > NOW())))))
      -- Time that counts by use may be over before its deadline.
      AND NOT EXISTS (SELECT 1 FROM guest_accesses a WHERE a.registration_id = p.registration_id AND a.username = p.code AND a.left_seconds = 0)
    ORDER BY p.status = 'paid' DESC, p.id DESC LIMIT 1`, [registrationId]);

/** Pix messages one phone number can get in an hour and in a day, whoever asks for them. */
const CHARGES_PER_HOUR = 5;
const CHARGES_PER_DAY = 15;

/**
 * Send the Pix to the phone of the registration. The number was only typed, and
 * the page may be open to the internet: a stranger must not be able to use it to
 * write to anyone, so the router has to see the buyer's phone on the hotspot.
 * `online`: it just did. Why nothing was sent stays on the sale, for the panel.
 */
async function sendCharge(portal: Portal, p: Purchase, online: boolean): Promise<void> {
  const { mac } = p;
  if (p.charge_message === 'waiting' || p.charge_message === 'sent') return;
  const note = (state: Purchase['charge_message']) => query(
    `UPDATE guest_purchases SET charge_message = $2, charge_message_at = NOW() WHERE id = $1 AND charge_message IS DISTINCT FROM 'waiting' AND charge_message IS DISTINCT FROM 'sent'`, [p.id, state]);
  if (!portal.config.pix_charge_whatsapp) { await note('off'); return; }
  const guest = await queryOne<{ data_encrypted: string }>(`SELECT data_encrypted FROM guest_registrations WHERE id = $1`, [p.registration_id]);
  if (!guest) return;
  const { phone } = guestData(guest);
  let here = online;
  if (!here && mac) {
    const { device } = await routerOf(portal);
    await onRouter(device, async (c) => { here = await c.seesHotspotHost(mac); })
      .catch((e) => console.warn(`[guest-pix] ${logSafe(device.name)}: ${logSafe((e as Error).message)}`));
  }
  if (!here) { await note('unseen'); return; }
  const key = `rl:guest-charge:${createHash('sha256').update(phone.replace(/\D/g, '')).digest('hex')}`;
  if ((await countHit(`${key}:h`, 3600)).count > CHARGES_PER_HOUR || (await countHit(`${key}:d`, 86_400)).count > CHARGES_PER_DAY) { await note('limit'); return; }
  await note('waiting');
  await sendVouchers();
}

export async function buy(portal: Portal, registrationId: number, guest: GuestData, planId: unknown, mac: string | null, link: string): Promise<string> {
  const plan = (await plansOf(portal)).find((p) => p.id === planId);
  if (!plan) throw new PortalError('Este plano não está mais à venda. Atualize a página.', 409);
  const again = await queryOne<{ public_id: string }>(
    `SELECT public_id FROM guest_purchases WHERE registration_id = $1 AND plan_id = $2 AND amount_cents = $3 AND status = 'pending'
        AND pix_code IS NOT NULL AND expires_at > NOW() + INTERVAL '10 minutes' ORDER BY id DESC LIMIT 1`, [registrationId, plan.id, plan.price_cents]);
  if (again) return again.public_id;

  const account = (await gatewayAccount(portal.config.gateway_id!))!;
  const { name, minutes, use_within_minutes, down_mbps, up_mbps, max_devices } = plan;
  const sold: SoldPlan = { name, minutes, use_within_minutes, down_mbps, up_mbps, max_devices };
  const publicId = randomBytes(18).toString('base64url').replace(/[-_]/g, 'x');
  const row = (await queryOne<{ id: number }>(
    `INSERT INTO guest_purchases (public_id, portal_id, device_id, registration_id, gateway_id, provider, test, place, plan_id, plan, amount_cents, link, mac, expires_at)
     SELECT $1, $2, d.id, $4, $5, $6, $7, d.name, $8, $9, $10, $11, $12, NOW() + make_interval(mins => $13) FROM devices d WHERE d.id = $3 RETURNING id`,
    [publicId, portal.id, portal.device_id, registrationId, portal.config.gateway_id, account.provider, account.test, plan.id, JSON.stringify(sold),
      plan.price_cents, link, mac, PIX_MINUTES]))!;
  try {
    const charge = await createCharge(account, { reference: publicId, cents: plan.price_cents, email: guest.email!, name: guest.name });
    await query(`UPDATE guest_purchases SET external_id = $2, pix_code = $3 WHERE id = $1`, [row.id, charge.id, charge.code]);
  } catch (e) {
    await query(`UPDATE guest_purchases SET status = 'failed' WHERE id = $1`, [row.id]);
    if (!(e instanceof PaymentError)) throw e;
    console.warn(`[guest-pix] ${logSafe(e.message)}`);
    throw new PortalError('Não foi possível gerar o Pix agora. Tente de novo em um minuto.', 503);
  }
  return publicId;
}

/** Put what was paid for on the router. Safe to repeat: the code is chosen once. */
async function deliver(p: Purchase): Promise<void> {
  if (!p.device_id || !p.portal_id || !p.code) return;
  const portal = await queryOne<{ public_id: string }>(`SELECT public_id FROM guest_portals WHERE id = $1`, [p.portal_id]);
  const open = portal && await openPortal(portal.public_id);
  if (!open) return;
  const { device, server } = await routerOf(open);
  await createLogin(device, server, { name: p.code, password: '', seconds: p.plan.minutes * 60, useWithin: p.plan.use_within_minutes ? p.plan.use_within_minutes * 60 : null, comment: `${BOUGHT}${p.public_id}`, limits: p.plan });
  await query(
    `UPDATE guest_purchases SET delivered_at = NOW(), whatsapp = CASE WHEN $2 THEN 'waiting' END, whatsapp_at = CASE WHEN $2 THEN NOW() END,
            warning = CASE WHEN $3 THEN 'waiting' END, warning_at = CASE WHEN $3 THEN NOW() END
      WHERE id = $1 AND delivered_at IS NULL`, [p.id, open.config.pix_whatsapp, open.config.pix_warn && p.plan.minutes >= SHORTEST_WARNED_MIN]);
  // Not waited for: the page already offers the way in.
  void sendVouchers();
  void timeToGetCode(open, p).catch((e) => console.warn(`[guest-pix] sale ${p.id}: ${logSafe((e as Error).message)}`));
}

const read = (id: number): Promise<Purchase | null> => queryOne<Purchase>(`SELECT * FROM guest_purchases WHERE id = $1`, [id]);

/** Ask the gateway, at most every few seconds per charge, and deliver when it is paid. */
export async function refresh(id: number): Promise<Purchase | null> {
  const mine = await queryOne<Purchase>(
    `UPDATE guest_purchases SET checked_at = NOW() WHERE id = $1 AND (checked_at IS NULL OR checked_at < NOW() - INTERVAL '4 seconds')
        AND ((status = 'pending' AND external_id IS NOT NULL) OR (status = 'paid' AND delivered_at IS NULL)) RETURNING *`, [id]);
  if (!mine) return read(id);
  try {
    if (mine.status === 'pending') {
      const account = mine.gateway_id === null ? null : await gatewayAccount(mine.gateway_id);
      if (!account) return mine;
      const state = await chargeState(account, mine.external_id!, { reference: mine.public_id, cents: mine.amount_cents });
      if (state === 'pending') return mine;
      await query(
        `UPDATE guest_purchases SET status = $2::text, paid_at = CASE WHEN $2::text = 'paid' THEN NOW() END, code = CASE WHEN $2::text = 'paid' THEN $3 END
          WHERE id = $1 AND status = 'pending'`, [id, state === 'paid' ? 'paid' : 'expired', generateCode()]);
    }
    const now = await read(id);
    if (now?.status === 'paid' && !now.delivered_at) await deliver(now);
  } catch (e) {
    // Paid stays paid, and pending stays pending: the poller tries again.
    console.warn(`[guest-pix] sale ${id}: ${logSafe((e as Error).message)}`);
  }
  return read(id);
}

/** Until when this person is online to pay, going by the last time it was asked for; null when it is over. */
export async function payingUntil(portal: Portal, p: Purchase): Promise<Date | null> {
  const row = await queryOne<{ until: Date }>(
    `SELECT MAX(created_at) + make_interval(mins => $2) AS until FROM guest_accesses WHERE registration_id = $1 AND kind = 'pay'`,
    [p.registration_id, portal.config.pix_minutes]);
  return row?.until && row.until.getTime() > Date.now() ? row.until : null;
}

/** End the minutes to pay this person has, or the router would answer "already in" to the next login. */
async function endPayTime(portal: Portal, registrationId: number): Promise<void> {
  const short = await query<{ username: string }>(`SELECT username FROM guest_accesses WHERE registration_id = $1 AND kind = 'pay' AND created_at > NOW() - INTERVAL '1 day'`, [registrationId]);
  if (short.length === 0) return;
  const { device } = await routerOf(portal);
  const names = new Set(short.map((s) => s.username));
  await onRouter(device, async (c) => {
    const users = (await c.getHotspotUsers()).filter((u) => names.has(u['name'] ?? '') && u['disabled'] !== 'true');
    const active = users.length > 0 ? await c.getHotspotSessions() : [];
    for (const u of users) await c.endHotspotUser(u['.id'], u['name'], active.filter((a) => a['user'] === u['name']).map((a) => a['.id']));
  }).catch((e) => console.warn(`[guest-pix] ${logSafe(device.name)}: ${logSafe((e as Error).message)}`));
}

/** A few minutes online to pay, and where the phone goes next: the page, or the router's login on the way to it. */
export async function timeToPay(portal: Portal, p: Purchase, page: string): Promise<string> {
  if (p.status !== 'pending' || p.expires_at.getTime() < Date.now()) throw new PortalError('Este Pix venceu. Escolha o plano de novo.', 409);
  const times = portal.config.pix_times;
  const used = times === 0 ? null : await queryOne<{ n: number }>(
    `SELECT COUNT(*)::int AS n FROM guest_accesses a JOIN guest_registrations r ON r.id = a.registration_id
      WHERE r.portal_id = $1 AND a.kind = 'pay' AND a.created_at > NOW() - INTERVAL '1 day'
        AND (r.cpf_hash = (SELECT cpf_hash FROM guest_registrations WHERE id = $2) OR a.mac = $3)`, [portal.id, p.registration_id, p.mac]);
  if (used && used.n >= times) throw new PortalError('Você já usou a internet para pagar hoje. Pague usando os dados móveis ou outro aparelho.', 409);
  const login = await startPayTime(portal, p);
  // Now that the phone is about to have internet; not waited for, the page shows the Pix too.
  void sendCharge(portal, p, login.online).catch((e) => console.warn(`[guest-pix] sale ${p.id}: ${logSafe((e as Error).message)}`));
  return login.online ? page : loginUrl(p.link, portal.router, login.username, login.password, page);
}

async function startPayTime(portal: Portal, p: Purchase): Promise<{ username: string; password: string; online: boolean }> {
  await endPayTime(portal, p.registration_id!);
  const login = await createShortLogin(portal, 'pay', portal.config.pix_minutes);
  await recordAccess(p.registration_id!, 'pay', login.username, p.mac);
  return { ...login, online: await letIn((await routerOf(portal)).device, p.mac, login.username, login.password) };
}

/**
 * Who paid when the minutes to pay were over, or nearly, has no internet for
 * the message with the code to arrive. They get the same minutes once more;
 * the time that was bought still starts only with the code.
 */
async function timeToGetCode(portal: Portal, p: Purchase): Promise<void> {
  if (!p.registration_id || !p.mac || !portal.config.pix_whatsapp) return;
  const last = await queryOne<{ left: number }>(
    `SELECT EXTRACT(EPOCH FROM MAX(created_at) + make_interval(mins => $2) - NOW())::float8 AS left FROM guest_accesses
      WHERE registration_id = $1 AND kind = 'pay' AND created_at > $3`, [p.registration_id, portal.config.pix_minutes, p.created_at]);
  // Never asked for them: this phone was not waiting on this Wi-Fi's internet to pay.
  if (last?.left == null || last.left > 60) return;
  const inside = await queryOne(`SELECT 1 FROM guest_accesses WHERE registration_id = $1 AND kind = 'pix' AND username = $2`, [p.registration_id, p.code]);
  if (!inside) await startPayTime(portal, p);
}

/** The way in with what was bought; the minutes to pay end here. */
export async function enterWith(portal: Portal, p: Purchase, page: string): Promise<string> {
  if (p.status !== 'paid' || !p.delivered_at || !p.code) throw new PortalError('Estamos liberando o seu acesso. Espere alguns segundos.', 409);
  if (p.registration_id !== null) {
    await endPayTime(portal, p.registration_id);
    await recordAccess(p.registration_id, 'pix', p.code, p.mac);
  }
  if (await letIn((await routerOf(portal)).device, p.mac, p.code, '')) return page;
  return loginUrl(p.link, portal.router, p.code, '');
}

let running = false;

/** From the poller: charges nobody is looking at, and paid ones the router didn't take yet. */
export async function checkPurchases(): Promise<void> {
  void sendVouchers();
  if (running) return;
  running = true;
  try {
    // After its time a charge is asked about for a day more, less often: a bank can be late.
    const rows = await query<{ id: number }>(
      `SELECT id FROM guest_purchases
        WHERE (status = 'pending' AND external_id IS NOT NULL
               AND (checked_at IS NULL OR checked_at < NOW() - CASE WHEN expires_at > NOW() - INTERVAL '10 minutes' THEN INTERVAL '10 seconds' ELSE INTERVAL '15 minutes' END))
           OR (status = 'paid' AND delivered_at IS NULL AND paid_at > NOW() - INTERVAL '30 days' AND (checked_at IS NULL OR checked_at < NOW() - INTERVAL '30 seconds'))
        ORDER BY checked_at NULLS FIRST LIMIT 200`);
    while (rows.length > 0) await Promise.all(rows.splice(0, 5).map((r) => refresh(r.id)));
    await query(`UPDATE guest_purchases SET status = 'expired' WHERE status = 'pending' AND expires_at < NOW() - INTERVAL '1 day'`);
  } finally {
    running = false;
  }
}
