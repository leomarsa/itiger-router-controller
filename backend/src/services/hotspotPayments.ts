import { query, queryOne } from '../config/database';
import { logSafe } from '../utils/logSafe';
import { refresh } from './guestPortal/purchases';
import { gatewayAccount } from './payments/gateways';
import { refundedCents } from './payments/pix';
import { PaymentError } from './payments/providers';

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
  code: string | null; whatsapp: string | null;
  created_at: Date; paid_at: Date | null; delivered_at: Date | null;
}
export interface PaymentTotals {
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
    p.registration_id, p.plan->>'name' AS plan, p.amount_cents, p.refunded_cents, p.code, p.whatsapp, p.created_at, p.paid_at, p.delivered_at
  FROM guest_purchases p LEFT JOIN payment_gateways g ON g.id = p.gateway_id`;

const PAGE = 50;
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
  return {
    sql: `($1::timestamptz IS NULL OR p.created_at >= $1) AND ($2::timestamptz IS NULL OR p.created_at < $2) AND ($3::int IS NULL OR p.device_id = $3)
      AND ($4 = '' OR p.public_id LIKE $4 || '%' OR p.external_id ILIKE $4 || '%' OR p.code ILIKE $4 || '%')`,
    values: [date(body.from), date(body.to), id(body.device_id), text], state, test: body.test === true,
  };
}

/** One page of sales, or all of them for a file, with the totals of the filter. */
export async function listPayments(body: Record<string, unknown>): Promise<{ rows: Payment[]; more: boolean; totals: PaymentTotals }> {
  const f = where(body);
  const limit = body.all === true ? FILE : PAGE;
  const before = Number.isInteger(body.before) ? body.before : null;
  const [rows, totals] = await Promise.all([
    query<Payment>(`${SELECT} WHERE ${f.sql} AND p.test = $5 AND ($6::text IS NULL OR ${STATE} = $6) AND ($7::bigint IS NULL OR p.id < $7) ORDER BY p.id DESC LIMIT ${limit + 1}`,
      [...f.values, f.test, f.state, before]),
    queryOne<PaymentTotals>(
      `SELECT COUNT(*) FILTER (WHERE p.test = $5 AND p.status = 'paid')::int AS paid,
              COALESCE(SUM(p.amount_cents) FILTER (WHERE p.test = $5 AND p.status = 'paid'), 0)::float8 AS paid_cents,
              COALESCE(SUM(p.refunded_cents) FILTER (WHERE p.test = $5 AND p.status = 'paid'), 0)::float8 AS refunded_cents,
              COUNT(*) FILTER (WHERE p.test = $5 AND ${STATE} = 'pending')::int AS pending,
              COUNT(*) FILTER (WHERE p.test <> $5)::int AS others
         FROM guest_purchases p WHERE ${f.sql}`, [...f.values, f.test]),
  ]);
  return { rows: rows.slice(0, limit), more: rows.length > limit, totals: totals! };
}

const paymentOf = (id: number): Promise<Payment | null> => queryOne<Payment>(`${SELECT} WHERE p.id = $1`, [id]);

/** What one guest bought, for their registration. */
export const paymentsOf = (registrationId: number): Promise<Payment[]> =>
  query<Payment>(`${SELECT} WHERE p.registration_id = $1 AND p.status <> 'failed' ORDER BY p.id DESC LIMIT 200`, [registrationId]);

interface Paid { id: number; public_id: string; external_id: string; amount_cents: number; gateway_id: number }

async function checkRefund(p: Paid): Promise<void> {
  const account = await gatewayAccount(p.gateway_id);
  if (!account) throw new PaymentError('A conta que recebeu este Pix foi removida do painel.');
  const cents = await refundedCents(account, p.external_id, { reference: p.public_id, cents: p.amount_cents });
  await query(`UPDATE guest_purchases SET refunded_cents = $2 WHERE id = $1`, [p.id, cents]);
}

/** Ask the gateway about one sale now. Null when there is no such sale. */
export async function checkPayment(id: number): Promise<Payment | null> {
  const p = await queryOne<Paid & { status: string }>(`SELECT id, public_id, external_id, amount_cents, gateway_id, status FROM guest_purchases WHERE id = $1`, [id]);
  if (!p) return null;
  if (p.status === 'paid') await checkRefund(p);
  else if (p.status === 'pending') await refresh(id);
  return paymentOf(id);
}

let checking = false;

/**
 * Money is given back on the gateway's own site, so this asks: every six hours
 * while the buyer may still give up (7 days, CDC art. 49), and a day more.
 */
export async function checkRefunds(): Promise<void> {
  if (checking) return;
  checking = true;
  try {
    const rows = await query<Paid>(
      `UPDATE guest_purchases SET refund_checked_at = NOW() WHERE id IN (
         SELECT id FROM guest_purchases WHERE status = 'paid' AND external_id IS NOT NULL AND gateway_id IS NOT NULL AND refunded_cents < amount_cents
            AND paid_at BETWEEN NOW() - INTERVAL '8 days' AND NOW() - INTERVAL '1 hour'
            AND (refund_checked_at IS NULL OR refund_checked_at < NOW() - INTERVAL '6 hours')
          ORDER BY refund_checked_at NULLS FIRST LIMIT 20) RETURNING id, public_id, external_id, amount_cents, gateway_id`);
    for (const p of rows) await checkRefund(p).catch((e) => console.warn(`[guest-pix] refund, sale ${p.id}: ${logSafe((e as Error).message)}`));
  } finally {
    checking = false;
  }
}
