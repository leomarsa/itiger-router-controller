import { query, queryOne } from '../config/database';
import { logSafe } from '../utils/logSafe';
import { pageAt } from '../utils/paging';
import { refresh } from './guestPortal/purchases';
import { gatewayAccount } from './payments/gateways';
import { feeCents, refundedCents } from './payments/pix';
import { PaymentError, type GatewayAccount } from './payments/providers';

/**
 * Guest Wi-Fi, Payments: what was charged, paid and given back. A sale keeps
 * no name; whoever may see it opens the registration, which is on the record.
 */
export const STATES = ['pending', 'paid', 'refunded', 'expired', 'failed'] as const;
export type PaymentState = (typeof STATES)[number];

export interface Payment {
  id: number;
  /** What the guest sees on the page and tells the support. */
  number: string;
  state: PaymentState; test: boolean; provider: string; gateway: string | null; external_id: string | null;
  place: string; device_id: number | null; registration_id: number | null;
  plan: string; amount_cents: number; refunded_cents: number;
  /** What the gateway kept; null while it hasn't said. */
  fee_cents: number | null;
  code: string | null;
  /** By WhatsApp: the Pix to pay, the code, and the warning before the end. */
  charge_message: string | null; whatsapp: string | null; warning: string | null;
  created_at: Date; paid_at: Date | null; delivered_at: Date | null;
}
export interface PaymentTotals {
  /** Sales of this kind in the state asked for: what the pages go through. */
  matching: number;
  paid: number; paid_cents: number; refunded_cents: number; pending: number;
  /** Sales left out for being of the other kind: test ones, or real ones. */
  others: number;
}

/** The message is shown to the person as it is. */
export class PaymentFilterError extends Error {}

// Past its time a charge may still turn out to be paid, but nobody can pay it any more.
const STATE = `CASE WHEN p.status = 'paid' AND p.refunded_cents >= p.amount_cents THEN 'refunded'
                    WHEN p.status = 'pending' AND p.expires_at < NOW() THEN 'expired' ELSE p.status END`;
const SELECT = `SELECT p.id, LEFT(p.public_id, 8) AS number, ${STATE} AS state, p.test, p.provider, g.name AS gateway, p.external_id, p.place, p.device_id,
    p.registration_id, p.plan->>'name' AS plan, p.amount_cents, p.refunded_cents, p.fee_cents, p.code, p.charge_message, p.whatsapp, p.warning, p.created_at, p.paid_at, p.delivered_at
  FROM guest_purchases p LEFT JOIN payment_gateways g ON g.id = p.gateway_id`;

/** Rows in one file: some years of a busy place. */
const FILE = 20_000;

/** The filters as SQL. `state` and `test` are apart, because the totals look past them. */
function where(body: Record<string, unknown>): { sql: string; values: unknown[]; state: PaymentState | null; test: boolean } {
  const bad = () => new PaymentFilterError('Filtro inválido. Atualize a página.');
  const date = (v: unknown): Date | null => {
    if (v === undefined || v === null || v === '') return null;
    const d = typeof v === 'string' && /^\d{4}-\d\d-\d\dT/.test(v) ? new Date(v) : null;
    if (!d || Number.isNaN(d.getTime())) throw bad();
    return d;
  };
  const id = (v: unknown): number | null => {
    if (v === undefined || v === null) return null;
    if (!Number.isInteger(v) || (v as number) < 1 || (v as number) >= 2 ** 31) throw bad();
    return v as number;
  };
  const state = body.state === undefined || body.state === null || body.state === '' ? null : STATES.find((s) => s === body.state);
  if (state === undefined || (body.text !== undefined && typeof body.text !== 'string')) throw bad();
  // The number, the gateway's own, or the code: from the start of each, or all of it.
  const text = ((body.text as string | undefined) ?? '').trim().slice(0, 100).replace(/[\\%_]/g, '\\$&');
  // For the accounts, a sale is of the day it was paid.
  const at = body.by_payment === true ? 'p.paid_at' : 'p.created_at';
  return {
    sql: `${body.by_payment === true ? `p.status = 'paid' AND ` : ''}($1::timestamptz IS NULL OR ${at} >= $1) AND ($2::timestamptz IS NULL OR ${at} < $2) AND ($3::int IS NULL OR p.device_id = $3)
      AND ($4 = '' OR p.public_id LIKE $4 || '%' OR p.external_id ILIKE $4 || '%' OR p.code ILIKE $4 || '%')`,
    values: [date(body.from), date(body.to), id(body.device_id), text], state, test: body.test === true,
  };
}

/** One page of sales, or all of them for a file, with the totals of the filter. */
export async function listPayments(body: Record<string, unknown>): Promise<{ rows: Payment[]; page: number; totals: PaymentTotals }> {
  const f = where(body);
  const values = [...f.values, f.test, f.state];
  const only = `p.test = $5 AND ($6::text IS NULL OR ${STATE} = $6)`;
  const totals = await queryOne<PaymentTotals>(
    `SELECT COUNT(*) FILTER (WHERE ${only})::int AS matching,
            COUNT(*) FILTER (WHERE p.test = $5 AND p.status = 'paid')::int AS paid,
            COALESCE(SUM(p.amount_cents) FILTER (WHERE p.test = $5 AND p.status = 'paid'), 0)::float8 AS paid_cents,
            COALESCE(SUM(p.refunded_cents) FILTER (WHERE p.test = $5 AND p.status = 'paid'), 0)::float8 AS refunded_cents,
            COUNT(*) FILTER (WHERE p.test = $5 AND ${STATE} = 'pending')::int AS pending,
            COUNT(*) FILTER (WHERE p.test <> $5)::int AS others
       FROM guest_purchases p WHERE ${f.sql}`, values);
  const { page, limit, offset } = body.all === true ? { page: 1, limit: FILE, offset: 0 } : pageAt(body, totals!.matching);
  const rows = await query<Payment>(`${SELECT} WHERE ${f.sql} AND ${only} ORDER BY p.id DESC LIMIT ${limit} OFFSET ${offset}`, values);
  return { rows, page, totals: totals! };
}

/** Money of some sales. `net` leaves out only the fees already known; `no_fee` counts the others. */
export interface Money { sales: number; gross_cents: number; fee_cents: number; refunded_cents: number; net_cents: number; no_fee: number }
type Group = Money & { name: string };
export interface Finance {
  totals: Money & { others: number };
  /** The period it is compared with; null when there is none. */
  previous: Money | null;
  /** By day, week (its Monday) or month, only where something was sold. */
  series: Group[];
  plans: Group[]; places: Group[];
  /** By hour of the day, "0" to "23". */
  hours: Group[];
}

const MONEY = `COUNT(*)::int AS sales, COALESCE(SUM(p.amount_cents), 0)::float8 AS gross_cents, COALESCE(SUM(p.fee_cents), 0)::float8 AS fee_cents,
  COALESCE(SUM(p.refunded_cents), 0)::float8 AS refunded_cents,
  COALESCE(SUM(p.amount_cents - p.refunded_cents - COALESCE(p.fee_cents, 0)), 0)::float8 AS net_cents,
  COUNT(*) FILTER (WHERE p.fee_cents IS NULL)::int AS no_fee`;
const LOCAL = 'p.paid_at AT TIME ZONE $6';
const STEPS = {
  day: (at: string) => `to_char(${at}, 'YYYY-MM-DD')`,
  week: (at: string) => `to_char(date_trunc('week', ${at}), 'YYYY-MM-DD')`,
  month: (at: string) => `to_char(${at}, 'YYYY-MM')`,
} as const;

/** The steps of the chart that was asked for, and the time zone its days are of. */
function stepsOf(body: Record<string, unknown>): { step: (at: string) => string; zone: string } {
  const step = typeof body.bucket === 'string' && Object.hasOwn(STEPS, body.bucket) ? STEPS[body.bucket as keyof typeof STEPS] : null;
  const zone = body.time_zone;
  try {
    if (!step || typeof zone !== 'string') throw new RangeError();
    new Intl.DateTimeFormat('en', { timeZone: zone });
    return { step, zone };
  } catch {
    throw new PaymentFilterError('Filtro inválido. Atualize a página.');
  }
}

/** Paid sales added up, in total and by time, plan and router. A refund counts on the day of its sale. */
export async function finance(body: Record<string, unknown>): Promise<Finance> {
  const only = { device_id: body.device_id, test: body.test, by_payment: true };
  const f = where({ ...only, from: body.from, to: body.to });
  const before = body.previous_from ? where({ ...only, from: body.previous_from, to: body.previous_to }) : null;
  const { step, zone } = stepsOf(body);
  const sum = (w: typeof f) => queryOne<Money>(`SELECT ${MONEY} FROM guest_purchases p WHERE ${w.sql} AND p.test = $5`, [...w.values, w.test]);
  const by = (name: string, order: string, dated = false) => query<Group>(
    `SELECT ${name} AS name, ${MONEY} FROM guest_purchases p LEFT JOIN devices d ON d.id = p.device_id
      WHERE ${f.sql} AND p.test = $5 GROUP BY 1 ORDER BY ${order} LIMIT 1000`, dated ? [...f.values, f.test, zone] : [...f.values, f.test]);
  const [totals, previous, others, series, plans, places, hours] = await Promise.all([
    sum(f), before && sum(before),
    queryOne<{ n: number }>(`SELECT COUNT(*)::int AS n FROM guest_purchases p WHERE ${f.sql} AND p.test <> $5`, [...f.values, f.test]),
    by(step(LOCAL), '1', true),
    by(`p.plan->>'name'`, 'gross_cents DESC, 1'),
    // The router's name today, or the one it had when it sold, if it is gone.
    by(`COALESCE(d.name, p.place)`, 'gross_cents DESC, 1'),
    by(`EXTRACT(HOUR FROM ${LOCAL})::int::text`, '1', true),
  ]);
  return { totals: { ...totals!, others: others!.n }, previous, series, plans, places, hours };
}

/** Charges in one state. */
interface StateSum { name: PaymentState; count: number; cents: number; refunded_cents: number }
interface Charges {
  states: StateSum[];
  /** How long half of those who paid took, at most; null while nobody did. */
  wait_seconds: number | null;
}
export interface Overview extends Charges {
  previous: Charges | null;
  /** Of the day they were made, only where there was any. */
  series: { name: string; paid: number; unpaid: number; paid_cents: number }[];
  others: number;
}

/** What became of the charges made in a period: paid, waiting, expired. A charge is of the day it was made. */
export async function overview(body: Record<string, unknown>): Promise<Overview> {
  const only = { device_id: body.device_id, test: body.test };
  const f = where({ ...only, from: body.from, to: body.to });
  const before = body.previous_from ? where({ ...only, from: body.previous_from, to: body.previous_to }) : null;
  const { step, zone } = stepsOf(body);
  const charges = async (w: typeof f): Promise<Charges> => {
    const [states, wait] = await Promise.all([
      query<StateSum>(`SELECT ${STATE} AS name, COUNT(*)::int AS count, SUM(p.amount_cents)::float8 AS cents, SUM(p.refunded_cents)::float8 AS refunded_cents
        FROM guest_purchases p WHERE ${w.sql} AND p.test = $5 GROUP BY 1 ORDER BY 1`, [...w.values, w.test]),
      queryOne<{ seconds: number | null }>(`SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY EXTRACT(EPOCH FROM p.paid_at - p.created_at)::float8) AS seconds
        FROM guest_purchases p WHERE ${w.sql} AND p.test = $5 AND p.status = 'paid'`, [...w.values, w.test]),
    ]);
    return { states, wait_seconds: wait!.seconds };
  };
  const [now, previous, series, others] = await Promise.all([
    charges(f), before && charges(before),
    query<Overview['series'][number]>(
      `SELECT ${step('p.created_at AT TIME ZONE $6')} AS name, COUNT(*) FILTER (WHERE p.status = 'paid')::int AS paid, COUNT(*) FILTER (WHERE p.status <> 'paid')::int AS unpaid,
              COALESCE(SUM(p.amount_cents) FILTER (WHERE p.status = 'paid'), 0)::float8 AS paid_cents
         FROM guest_purchases p WHERE ${f.sql} AND p.test = $5 GROUP BY 1 ORDER BY 1 LIMIT 1000`, [...f.values, f.test, zone]),
    queryOne<{ n: number }>(`SELECT COUNT(*)::int AS n FROM guest_purchases p WHERE ${f.sql} AND p.test <> $5`, [...f.values, f.test]),
  ]);
  return { ...now, previous, series, others: others!.n };
}

const paymentOf = (id: number): Promise<Payment | null> => queryOne<Payment>(`${SELECT} WHERE p.id = $1`, [id]);

/** What one guest bought, for their registration. */
export const paymentsOf = (registrationId: number): Promise<Payment[]> =>
  query<Payment>(`${SELECT} WHERE p.registration_id = $1 AND p.status <> 'failed' ORDER BY p.id DESC LIMIT 200`, [registrationId]);

interface Paid { id: number; public_id: string; external_id: string; amount_cents: number; gateway_id: number }
const PAID = 'id, public_id, external_id, amount_cents, gateway_id';

async function accountOf(p: Paid): Promise<GatewayAccount> {
  const account = await gatewayAccount(p.gateway_id);
  if (!account) throw new PaymentError('A conta que recebeu este Pix foi removida do painel.');
  return account;
}

async function checkFee(p: Paid): Promise<void> {
  const fee = await feeCents(await accountOf(p), p.external_id, { reference: p.public_id, cents: p.amount_cents });
  if (fee !== null) await query(`UPDATE guest_purchases SET fee_cents = $2 WHERE id = $1`, [p.id, fee]);
}

async function checkRefund(p: Paid): Promise<void> {
  const account = await accountOf(p);
  const cents = await refundedCents(account, p.external_id, { reference: p.public_id, cents: p.amount_cents });
  const changed = await query(`UPDATE guest_purchases SET refunded_cents = $2 WHERE id = $1 AND refunded_cents <> $2 RETURNING id`, [p.id, cents]);
  // The gateway may give its fee back too.
  if (changed.length > 0) await checkFee(p);
}

/** Ask the gateway about one sale now. Null when there is no such sale. */
export async function checkPayment(id: number): Promise<Payment | null> {
  const p = await queryOne<Paid & { status: string }>(`SELECT ${PAID}, status FROM guest_purchases WHERE id = $1`, [id]);
  if (!p) return null;
  if (p.status === 'paid') {
    await checkRefund(p);
    await checkFee(p);
  }
  else if (p.status === 'pending') await refresh(id);
  return paymentOf(id);
}

let checking = false;

/**
 * Money is given back on the gateway's own site, so this asks: every six hours
 * while the buyer may still give up (7 days, CDC art. 49), and a day more;
 * then once a week, for the 180 days in which Mercado Pago can still give back.
 */
export async function checkRefunds(): Promise<void> {
  if (checking) return;
  checking = true;
  try {
    const rows = await query<Paid>(
      `UPDATE guest_purchases SET refund_checked_at = NOW() WHERE id IN (
         SELECT id FROM guest_purchases WHERE status = 'paid' AND external_id IS NOT NULL AND gateway_id IS NOT NULL AND refunded_cents < amount_cents
            AND paid_at BETWEEN NOW() - INTERVAL '180 days' AND NOW() - INTERVAL '1 hour'
            AND (refund_checked_at IS NULL OR refund_checked_at < NOW() - CASE WHEN paid_at > NOW() - INTERVAL '8 days' THEN INTERVAL '6 hours' ELSE INTERVAL '7 days' END)
          ORDER BY refund_checked_at NULLS FIRST LIMIT 20) RETURNING ${PAID}`);
    for (const p of rows) await checkRefund(p).catch((e) => console.warn(`[guest-pix] refund, sale ${p.id}: ${logSafe((e as Error).message)}`));
  } finally {
    checking = false;
  }
}

let asking = false;

/** The fee of each new sale: right after it is paid, then less and less often, for about a week. */
export async function checkFees(): Promise<void> {
  if (asking) return;
  asking = true;
  try {
    const rows = await query<Paid>(
      `UPDATE guest_purchases SET fee_checked_at = NOW(), fee_tries = fee_tries + 1 WHERE id IN (
         SELECT id FROM guest_purchases WHERE status = 'paid' AND fee_cents IS NULL AND external_id IS NOT NULL AND gateway_id IS NOT NULL AND fee_tries < 16
            AND (fee_checked_at IS NULL OR fee_checked_at < NOW() - INTERVAL '2 minutes' * POWER(2, LEAST(fee_tries, 9)))
          ORDER BY fee_checked_at NULLS FIRST LIMIT 20) RETURNING ${PAID}`);
    for (const p of rows) await checkFee(p).catch((e) => console.warn(`[guest-pix] fee, sale ${p.id}: ${logSafe((e as Error).message)}`));
  } finally {
    asking = false;
  }
}
