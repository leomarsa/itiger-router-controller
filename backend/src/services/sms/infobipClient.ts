/**
 * The two Infobip calls the panel makes: send one SMS (POST /sms/3/messages)
 * and read its delivery report (GET /sms/3/reports).
 * https://www.infobip.com/docs/developer-resources/quickstart
 *
 * Only known fields leave this file, never what the server wrote.
 */
export interface InfobipAccount { base_url: string; api_key: string; sender: string }

/** The message is shown to the person as it is. */
export class SmsError extends Error {}

export type Delivery = 'sent' | 'delivered' | 'failed';
export interface SmsStatus { state: Delivery; error: string | null }

/** https://www.infobip.com/docs/developer-resources/api-fundamentals/message-status-codes */
const REASONS = new Map<string, string>([
  ['REJECTED_NOT_ENOUGH_CREDITS', 'A conta Infobip está sem créditos.'],
  ['REJECTED_PREPAID_PACKAGE_EXPIRED', 'Os créditos da conta Infobip venceram.'],
  ['REJECTED_DESTINATION_NOT_REGISTERED', 'A conta Infobip está em teste e só envia para o número confirmado nela.'],
  ['REJECTED_NETWORK', 'A conta Infobip não envia para a operadora ou o país desse número.'],
  ['REJECTED_ROUTE_NOT_AVAILABLE', 'A conta Infobip não envia para a operadora ou o país desse número.'],
  ['REJECTED_PREFIX_MISSING', 'A Infobip não reconheceu esse número. Confira o DDD e o código do país.'],
  ['REJECTED_DESTINATION', 'A Infobip não reconheceu esse número. Confira o DDD e o código do país.'],
  ['REJECTED_SOURCE', 'O remetente não está registrado na conta Infobip.'],
  ['REJECTED_SENDER', 'O remetente está bloqueado na conta Infobip.'],
  ['REJECTED_DESTINATION_BLOCKLISTED', 'Esse número está bloqueado na Infobip ou na operadora.'],
  ['REJECTED_DND', 'Esse número não aceita SMS de empresas.'],
  ['REJECTED_FLOODING_FILTER', 'A Infobip segurou o envio: foram muitas mensagens seguidas para esse número.'],
]);

const get = (data: unknown, key: string): unknown =>
  (data && typeof data === 'object' && Object.hasOwn(data, key) ? (data as Record<string, unknown>)[key] : undefined);
const first = (list: unknown): unknown => (Array.isArray(list) ? list[0] : undefined);

/** Groups: 1 pending, 2 undeliverable, 3 delivered, 4 expired, 5 rejected. Within 3, only "to operator" isn't final. */
export function readStatus(status: unknown): SmsStatus {
  const raw = get(status, 'name');
  const name = typeof raw === 'string' && /^[A-Z_]{1,60}$/.test(raw) ? raw : 'desconhecido';
  switch (get(status, 'groupId')) {
    case 1: return { state: 'sent', error: null };
    case 3: return { state: name === 'DELIVERED_TO_OPERATOR' ? 'sent' : 'delivered', error: null };
    case 2: return { state: 'failed', error: `A operadora não entregou o SMS (${name}).` };
    case 4: return { state: 'failed', error: 'O SMS venceu antes de chegar ao celular.' };
    default: return { state: 'failed', error: REASONS.get(name) ?? `A Infobip recusou o SMS (${name}).` };
  }
}

async function call(account: InfobipAccount, method: 'GET' | 'POST', path: string, body?: unknown): Promise<unknown> {
  let res: Response;
  try {
    res = await fetch(`${account.base_url}${path}`, {
      method,
      // The key must not follow a redirect to another server.
      redirect: 'error',
      signal: AbortSignal.timeout(15_000),
      headers: {
        Authorization: `App ${account.api_key}`, Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch (err) {
    throw new SmsError((err as Error).name === 'TimeoutError' ? 'A Infobip não respondeu a tempo.' : 'Não foi possível conectar à Infobip. Confira a internet e o endereço da API.');
  }
  if (res.status === 401) throw new SmsError('A Infobip recusou a chave (API key).');
  if (res.status === 403) throw new SmsError('A chave (API key) não tem permissão para enviar SMS. Na Infobip, dê a ela o escopo sms:message:send.');
  if (res.status === 429) throw new SmsError('A Infobip recebeu pedidos demais. Tente de novo em um minuto.');
  if (!res.ok) throw new SmsError(`A Infobip respondeu com erro HTTP ${res.status}.`);
  return res.json().catch(() => { throw new SmsError('Esse endereço não respondeu como a API da Infobip.'); });
}

/** Hands one SMS to Infobip. "sent" means accepted; the delivery report comes later. */
export async function sendSms(account: InfobipAccount, to: string, text: string): Promise<{ id: string | null; status: SmsStatus }> {
  const data = await call(account, 'POST', '/sms/3/messages', {
    messages: [{ sender: account.sender, destinations: [{ to }], content: { text } }],
  });
  const message = first(get(data, 'messages'));
  if (!message) throw new SmsError('Esse endereço não respondeu como a API da Infobip.');
  const id = get(message, 'messageId');
  return { id: typeof id === 'string' && /^[\w-]{1,100}$/.test(id) ? id : null, status: readStatus(get(message, 'status')) };
}

/** Null while there is no report. Infobip hands each report out once, so the caller keeps it. */
export async function deliveryReport(account: InfobipAccount, id: string): Promise<SmsStatus | null> {
  const results = get(await call(account, 'GET', `/sms/3/reports?messageId=${encodeURIComponent(id)}`), 'results');
  const report = Array.isArray(results) ? results.find((r) => get(r, 'messageId') === id) : undefined;
  return report ? readStatus(get(report, 'status')) : null;
}
