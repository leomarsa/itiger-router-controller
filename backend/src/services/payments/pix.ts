import { call, field, PaymentError, unexpected, type GatewayAccount } from './providers';

/**
 * A Pix charge: made, then asked about until it is paid or its time is up.
 * The gateway is always asked; nothing it might send us is believed.
 *
 * Mercado Pago's Orders API is the only one that sells for now.
 */
export const SELLS = 'mercadopago';
/** The shortest time Mercado Pago accepts. */
export const PIX_MINUTES = 30;

export interface Charge { reference: string; cents: number; email: string; name: string }
export type ChargeState = 'pending' | 'paid' | 'over';

const reais = (cents: number): string => `${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, '0')}`;
const inside = (body: unknown, ...path: (string | number)[]): unknown =>
  path.reduce<unknown>((at, key) => (at && typeof at === 'object' && Object.hasOwn(at, key) ? (at as Record<string | number, unknown>)[key] : undefined), body);

function sells(account: GatewayAccount): void {
  if (account.provider !== SELLS) throw new PaymentError('Por enquanto, a venda por Pix funciona só com o Mercado Pago.');
}

/** Returns the gateway's id and the text of the QR code ("copia e cola"). */
export async function createCharge(account: GatewayAccount, c: Charge): Promise<{ id: string; code: string }> {
  sells(account);
  const { status, body } = await call(account, '/v1/orders', {
    key: c.reference,
    body: {
      type: 'online', processing_mode: 'automatic', external_reference: c.reference, total_amount: reais(c.cents),
      payer: { email: c.email, first_name: c.name.split(' ')[0] },
      transactions: { payments: [{ amount: reais(c.cents), payment_method: { id: 'pix', type: 'bank_transfer' }, expiration_time: `PT${PIX_MINUTES}M` }] },
    },
  });
  const id = field(body, 'id');
  const code = inside(body, 'transactions', 'payments', 0, 'payment_method', 'qr_code');
  if (status !== 201 && status !== 200) throw new PaymentError(`Mercado Pago: a cobrança foi recusada (HTTP ${status}).`);
  if (!/^[\w-]{1,100}$/.test(id) || typeof code !== 'string' || !/^[\x20-\x7e]{20,1000}$/.test(code)) throw unexpected('mercadopago', status);
  return { id, code };
}

type Sale = Pick<Charge, 'reference' | 'cents'>;

/** The order, once it is sure to be this sale's: another one's answer, or another amount, never counts. */
async function orderOf(account: GatewayAccount, id: string, c: Sale): Promise<unknown> {
  sells(account);
  const { status, body } = await call(account, `/v1/orders/${encodeURIComponent(id)}`);
  if (status !== 200 || field(body, 'external_reference') !== c.reference || Number(field(body, 'total_amount')) !== c.cents / 100) throw unexpected('mercadopago', status);
  return body;
}

export async function chargeState(account: GatewayAccount, id: string, c: Sale): Promise<ChargeState> {
  const body = await orderOf(account, id, c);
  const now = field(body, 'status');
  if (now === 'processed' && field(body, 'status_detail') === 'accredited') return 'paid';
  // Anything unknown is asked about again, not given up on: it may be somebody's money.
  return ['canceled', 'cancelled', 'expired', 'failed', 'refunded', 'charged_back'].includes(now) ? 'over' : 'pending';
}

/** How much of a paid sale was given back. Mercado Pago keeps a partial refund under "processed". */
export async function refundedCents(account: GatewayAccount, id: string, c: Sale): Promise<number> {
  const body = await orderOf(account, id, c);
  if (field(body, 'status') === 'refunded' || field(body, 'status_detail') === 'refunded') return c.cents;
  if (field(body, 'status_detail') !== 'partially_refunded') return 0;
  const refunds = inside(body, 'transactions', 'refunds');
  const cents = (Array.isArray(refunds) ? refunds : []).filter((r) => field(r, 'status') !== 'failed')
    .reduce((sum: number, r) => sum + (Math.round(Number(field(r, 'amount')) * 100) || 0), 0);
  return Math.min(Math.max(cents, 0), c.cents);
}

const cents = (value: unknown): number | null => {
  const n = typeof value === 'number' || (typeof value === 'string' && value.trim() !== '') ? Math.round(Number(value) * 100) : NaN;
  return Number.isSafeInteger(n) ? n : null;
};

/**
 * What the gateway kept of a paid sale, or null while it doesn't say.
 * An order has no fee in it: the payment behind it does, found by the number
 * the order gives, or else by our own reference.
 */
export async function feeCents(account: GatewayAccount, id: string, c: Sale): Promise<number | null> {
  const order = await orderOf(account, id, c);
  const ours = (p: unknown, listed: boolean): boolean => {
    const reference = field(p, 'external_reference');
    return cents(inside(p, 'transaction_amount')) === c.cents && (reference === c.reference || (listed && reference === ''));
  };
  let payment: unknown = null;
  const number = field(inside(order, 'transactions', 'payments', 0), 'reference_id');
  if (/^\d{1,20}$/.test(number)) {
    const { status, body } = await call(account, `/v1/payments/${number}`);
    if (status === 200 && ours(body, true)) payment = body;
  }
  if (!payment) {
    const { status, body } = await call(account, `/v1/payments/search?external_reference=${encodeURIComponent(c.reference)}`);
    const found = status === 200 ? inside(body, 'results') : null;
    payment = (Array.isArray(found) ? found : []).find((p) => ours(p, false) && ['approved', 'refunded'].includes(field(p, 'status'))) ?? null;
  }
  if (!payment) return null;
  const fees = inside(payment, 'fee_details');
  const net = cents(inside(payment, 'transaction_details', 'net_received_amount'));
  let fee: number | null = null;
  if (Array.isArray(fees) && fees.length > 0) {
    fee = fees.filter((f) => field(f, 'fee_payer') !== 'payer').reduce((sum: number, f) => sum + (cents(inside(f, 'amount')) ?? NaN), 0);
  } else if (net !== null && net > 0 && !cents(inside(payment, 'transaction_amount_refunded'))) {
    // After a refund the net amount may already leave it out, so it says nothing about the fee.
    fee = c.cents - net;
  }
  return fee !== null && fee >= 0 && fee <= c.cents ? fee : null;
}
