import { query, queryOne } from '../../config/database';
import { decrypt, encrypt } from '../../utils/crypto';
import { checkAccount, PaymentError, PROVIDER_IDS, type GatewayAccount, type GatewayKeys, type ProviderId } from './providers';

/**
 * The accounts that receive what guests pay: more than one, since each place
 * can have its own. The keys are encrypted and never leave the server again.
 */
export const KEY_MASK = '••••••••';

export interface GatewayView {
  id: number; name: string; provider: ProviderId; test: boolean; key: string; webhook_secret: string;
  account: string | null; checked_at: Date | null; check_error: string | null;
}
interface Row extends Omit<GatewayView, 'key' | 'webhook_secret'> { credentials_encrypted: string }

const keysOf = (row: Row): GatewayKeys => JSON.parse(decrypt(row.credentials_encrypted)) as GatewayKeys;

function view({ credentials_encrypted: _sealed, ...row }: Row, keys: GatewayKeys): GatewayView {
  return { ...row, key: KEY_MASK, webhook_secret: keys.webhook_secret ? KEY_MASK : '' };
}

const FIELDS = `id, name, provider, test, credentials_encrypted, account, checked_at, check_error`;
const find = (id: number): Promise<Row | null> => queryOne<Row>(`SELECT ${FIELDS} FROM payment_gateways WHERE id = $1`, [id]);

export async function listGateways(): Promise<GatewayView[]> {
  return (await query<Row>(`SELECT ${FIELDS} FROM payment_gateways ORDER BY name, id`)).map((r) => view(r, keysOf(r)));
}

/** A typed key; empty when it wasn't changed. */
function typed(raw: unknown): string {
  const text = typeof raw === 'string' && raw !== KEY_MASK ? raw.trim() : '';
  if (text.length > 500 || /[^\x21-\x7e]/.test(text)) throw new PaymentError('A chave tem um espaço ou caractere inválido. Copie e cole de novo.');
  return text;
}

function parse(body: Record<string, unknown>, saved: Row | null): GatewayAccount & { name: string } {
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  if (name.length < 2 || name.length > 80) throw new PaymentError('Dê um nome de 2 a 80 caracteres a esta conta.');
  const provider = PROVIDER_IDS.find((p) => p === body.provider);
  if (!provider) throw new PaymentError('Escolha o gateway de pagamento.');
  if (typeof body.test !== 'boolean') throw new PaymentError('Escolha o ambiente: teste ou produção.');
  const { test } = body;
  // A saved key is only ever used for what it was saved for.
  const same = saved && saved.provider === provider && saved.test === test ? keysOf(saved) : null;
  const key = typed(body.key) || same?.key;
  if (!key) throw new PaymentError(saved ? 'O gateway ou o ambiente mudou. Digite a chave de novo.' : 'Informe a chave da conta.');
  if (provider === 'asaas') {
    const isTest = key.startsWith('$aact_hmlg_');
    if (isTest !== test && (isTest || key.startsWith('$aact_prod_'))) {
      throw new PaymentError(isTest ? 'Esta chave do Asaas é de teste. Escolha o ambiente de teste.' : 'Esta chave do Asaas é de produção. Escolha o ambiente de produção.');
    }
  }
  // Cleared on purpose, or kept as it was.
  const secret = provider !== 'mercadopago' ? '' : body.webhook_secret === KEY_MASK ? same?.webhook_secret ?? '' : typed(body.webhook_secret);
  return { name, provider, test, keys: { key, ...(secret && { webhook_secret: secret }) } };
}

async function check(id: number, account: GatewayAccount): Promise<GatewayView | null> {
  let owner: string | null = null;
  let error: string | null = null;
  try {
    owner = await checkAccount(account);
  } catch (err) {
    if (!(err instanceof PaymentError)) throw err;
    error = err.message;
  }
  // The two kinds of key start alike, and sales marked as real would give the internet away.
  const testUser = account.provider === 'mercadopago' && !account.test && owner !== null && /^test_?user/i.test(owner);
  if (testUser) error = 'Esta chave é de um usuário de teste do Mercado Pago, então a conta ficou como Teste. Para receber dinheiro de verdade, use a chave de produção da sua conta.';
  const row = await queryOne<Row>(
    `UPDATE payment_gateways SET account = COALESCE($2, account), checked_at = NOW(), check_error = $3, test = test OR $4 WHERE id = $1 RETURNING ${FIELDS}`, [id, owner, error, testUser]);
  return row && view(row, account.keys);
}

/** Saves the account and tests it: a key that doesn't work yet is kept, with what the gateway said. */
export async function saveGateway(body: Record<string, unknown>, id: number | null): Promise<GatewayView | null> {
  const saved = id === null ? null : await find(id);
  if (id !== null && !saved) return null;
  const { name, ...account } = parse(body, saved);
  const taken = await queryOne(`SELECT 1 FROM payment_gateways WHERE LOWER(name) = LOWER($1) AND id IS DISTINCT FROM $2::int`, [name, id]);
  if (taken) throw new PaymentError('Já existe uma conta com esse nome.');
  const values = [name, account.provider, account.test, encrypt(JSON.stringify(account.keys))];
  const row = id === null
    ? await queryOne<{ id: number }>(`INSERT INTO payment_gateways (name, provider, test, credentials_encrypted) VALUES ($1, $2, $3, $4) RETURNING id`, values)
    // What was known of the account may not be true of this key.
    : await queryOne<{ id: number }>(
      `UPDATE payment_gateways SET name = $1, provider = $2, test = $3, credentials_encrypted = $4, account = NULL, updated_at = NOW() WHERE id = $5 RETURNING id`, [...values, id]);
  return row && check(row.id, account);
}

export async function testGateway(id: number): Promise<GatewayView | null> {
  const row = await find(id);
  return row && check(id, { provider: row.provider, test: row.test, keys: keysOf(row) });
}

/** The account with its keys, to charge with. */
export async function gatewayAccount(id: number): Promise<GatewayAccount | null> {
  const row = await find(id);
  return row && { provider: row.provider, test: row.test, keys: keysOf(row) };
}

export async function removeGateway(id: number): Promise<boolean> {
  const used = await queryOne<{ place: string }>(
    `SELECT d.name AS place FROM guest_portals p JOIN devices d ON d.id = p.device_id WHERE p.config->>'pix' = 'true' AND p.config->>'gateway_id' = $1::text
     UNION ALL SELECT place FROM guest_purchases WHERE gateway_id = $1::int AND status = 'pending' AND expires_at > NOW() LIMIT 1`, [id]);
  if (used) throw new PaymentError(`Esta conta recebe o Pix de ${used.place}. Troque a conta na página do visitante antes de remover.`);
  return (await query(`DELETE FROM payment_gateways WHERE id = $1 RETURNING id`, [id])).length > 0;
}
