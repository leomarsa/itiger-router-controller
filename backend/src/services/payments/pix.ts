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

export async function chargeState(account: GatewayAccount, id: string, c: Pick<Charge, 'reference' | 'cents'>): Promise<ChargeState> {
  sells(account);
  const { status, body } = await call(account, `/v1/orders/${encodeURIComponent(id)}`);
  // Another sale's answer, or another amount, never releases this one.
  if (status !== 200 || field(body, 'external_reference') !== c.reference || Number(field(body, 'total_amount')) !== c.cents / 100) throw unexpected('mercadopago', status);
  const now = field(body, 'status');
  if (now === 'processed' && field(body, 'status_detail') === 'accredited') return 'paid';
  // Anything unknown is asked about again, not given up on: it may be somebody's money.
  return ['canceled', 'cancelled', 'expired', 'failed', 'refunded', 'charged_back'].includes(now) ? 'over' : 'pending';
}
