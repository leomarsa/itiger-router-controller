/**
 * The payment companies the panel can talk to, and how each one's key is
 * tested: one read that moves no money and changes nothing.
 *
 * Only known fields leave this file, never what the server wrote.
 */
export type ProviderId = 'mercadopago' | 'pagbank' | 'asaas';
export const PROVIDER_IDS: readonly ProviderId[] = ['mercadopago', 'pagbank', 'asaas'];

export interface GatewayKeys {
  /** Mercado Pago's Access Token, PagBank's token or Asaas's API key. */
  key: string;
  /** Mercado Pago signs its payment notices with this. */
  webhook_secret?: string;
}
export interface GatewayAccount { provider: ProviderId; test: boolean; keys: GatewayKeys }

/** The message is shown to the person as it is. */
export class PaymentError extends Error {}

const NAMES: Record<ProviderId, string> = { mercadopago: 'Mercado Pago', pagbank: 'PagBank', asaas: 'Asaas' };

/** The key only ever goes to these addresses. */
function baseUrl({ provider, test }: GatewayAccount): string {
  switch (provider) {
    // One address: with Mercado Pago, the key itself says whether it is a test.
    case 'mercadopago': return 'https://api.mercadopago.com';
    case 'pagbank': return test ? 'https://sandbox.api.pagseguro.com' : 'https://api.pagseguro.com';
    case 'asaas': return test ? 'https://api-sandbox.asaas.com/v3' : 'https://api.asaas.com/v3';
  }
}

/** One request to the gateway: a GET, or a POST when there is something to send. */
export async function call(account: GatewayAccount, path: string, send?: { body: unknown; key: string }): Promise<{ status: number; body: unknown }> {
  const name = NAMES[account.provider];
  try {
    const res = await fetch(`${baseUrl(account)}${path}`, {
      // The key must not follow a redirect to another server.
      redirect: 'error',
      ...(send && { method: 'POST', body: JSON.stringify(send.body) }),
      signal: AbortSignal.timeout(15_000),
      headers: {
        Accept: 'application/json', 'User-Agent': 'iTiger-Router-Controller',
        // The same key again never makes a second charge.
        ...(send && { 'Content-Type': 'application/json', 'X-Idempotency-Key': send.key }),
        ...(account.provider === 'asaas' ? { access_token: account.keys.key } : { Authorization: `Bearer ${account.keys.key}` }),
      },
    });
    const body: unknown = await res.json().catch(() => null);
    if (res.status === 401) throw new PaymentError(`${name}: a chave foi recusada. Confira se ela está completa e se é do ambiente escolhido.`);
    if (res.status === 403) throw new PaymentError(`${name}: a conta ou a chave não tem permissão para usar a API. Libere o acesso no site do gateway.`);
    if (res.status === 429) throw new PaymentError(`${name}: pedidos demais. Tente de novo em um minuto.`);
    if (res.status >= 500 || body === null || typeof body !== 'object') throw new PaymentError(`${name}: o serviço está com problema agora (HTTP ${res.status}). Tente mais tarde.`);
    return { status: res.status, body };
  } catch (err) {
    if (err instanceof PaymentError) throw err;
    throw new PaymentError(`${name}: sem resposta. Confira a internet do servidor.`);
  }
}

/** One plain value of an answer, cut and without control characters; '' when it isn't there. */
export const field = (body: unknown, name: string): string => {
  const v = body && typeof body === 'object' && Object.hasOwn(body, name) ? (body as Record<string, unknown>)[name] : undefined;
  // eslint-disable-next-line no-control-regex
  return typeof v === 'string' || typeof v === 'number' ? String(v).replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 100) : '';
};

export const unexpected = (provider: ProviderId, status: number): PaymentError =>
  new PaymentError(`${NAMES[provider]}: resposta inesperada (HTTP ${status}).`);

/** Tests the key and returns whose account it opens, as far as the gateway says; throws PaymentError. */
export async function checkAccount(account: GatewayAccount): Promise<string | null> {
  switch (account.provider) {
    case 'mercadopago': {
      const { status, body } = await call(account, '/users/me');
      if (status !== 200 || !field(body, 'id')) throw unexpected('mercadopago', status);
      return [field(body, 'nickname'), field(body, 'id')].filter(Boolean).join(' · ');
    }
    case 'pagbank': {
      // PagBank has no "who am I": an order that doesn't exist is "not found" with a good key and 401 with a bad one.
      const { status } = await call(account, '/orders/ORDE_00000000-0000-0000-0000-000000000000');
      if (status !== 404 && status !== 400 && status !== 200) throw unexpected('pagbank', status);
      return null;
    }
    case 'asaas': {
      const { status } = await call(account, '/payments?limit=1');
      if (status !== 200) throw unexpected('asaas', status);
      // The name is a courtesy: a key may be allowed to charge and not to read the account.
      const info = await call(account, '/myAccount/commercialInfo/').catch(() => null);
      return field(info?.body, 'companyName') || field(info?.body, 'name') || null;
    }
  }
}
