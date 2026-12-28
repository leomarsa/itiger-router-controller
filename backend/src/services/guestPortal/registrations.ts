import { createHash, createHmac, randomBytes } from 'crypto';
import { query, queryOne } from '../../config/database';
import { decrypt, encrypt } from '../../utils/crypto';
import { BRAZIL_STATES, isCpf } from '../../utils/organization';
import { PortalError } from './config';

/**
 * Guest registrations: what is asked, checked and kept.
 *
 * Name, CPF, phone and address are encrypted together. The CPF is found again
 * by a keyed hash: a plain one could be reversed by trying every CPF. The key
 * is random, kept encrypted beside the other secrets, so changing the
 * encryption key doesn't lose the index.
 */
export interface GuestAddress { postal_code: string; street: string; number: string; district: string; city: string; region: string }
export interface GuestData { name: string; cpf: string; phone: string; address: GuestAddress | null; /** Only from who buys. */ email?: string }

const HASH_SETTING = 'guest_portal_hash';
let hashKey: string | null = null;

async function cpfKey(): Promise<string> {
  if (hashKey) return hashKey;
  await query(
    `INSERT INTO app_settings (key, value) VALUES ($1, $2) ON CONFLICT (key) DO NOTHING`,
    [HASH_SETTING, JSON.stringify({ key_encrypted: encrypt(randomBytes(32).toString('hex')) })]);
  // Read back: another process may have been first.
  const row = await queryOne<{ value: { key_encrypted: string } }>(`SELECT value FROM app_settings WHERE key = $1`, [HASH_SETTING]);
  hashKey = decrypt(row!.value.key_encrypted);
  return hashKey;
}

export const cpfHash = async (cpf: string): Promise<string> => createHmac('sha256', await cpfKey()).update(cpf).digest('hex');
export const tokenHash = (token: string): string => createHash('sha256').update(token).digest('hex');

const string = (v: unknown, max: number): string => (typeof v === 'string' ? v.normalize('NFC').replace(/\s+/g, ' ').trim().slice(0, max + 1) : '');
const digits = (v: unknown): string => string(v, 40).replace(/\D/g, '');

/** Area codes in use in Brazil start at 11 and never have a zero. */
const MOBILE = /^[1-9][1-9]9\d{8}$/;

export function parseCpf(raw: unknown): string {
  const cpf = digits(raw);
  if (!isCpf(cpf)) throw new PortalError('CPF inválido. Confira os números.');
  return cpf;
}

export function parsePhone(raw: unknown): string {
  const phone = digits(raw).replace(/^55(?=\d{11}$)/, '');
  if (!MOBILE.test(phone)) throw new PortalError('WhatsApp/Celular inválido. Use DDD e número, como (65) 99999-1234.');
  return phone;
}

function parseAddress(raw: unknown): GuestAddress | null {
  const a = new Map(Object.entries(raw && typeof raw === 'object' ? raw : {}));
  const address: GuestAddress = {
    postal_code: digits(a.get('postal_code')), street: string(a.get('street'), 120), number: string(a.get('number'), 20),
    district: string(a.get('district'), 120), city: string(a.get('city'), 120), region: string(a.get('region'), 2).toUpperCase(),
  };
  if (Object.values(address).every((v) => v === '')) return null;
  if (!/^\d{8}$/.test(address.postal_code)) throw new PortalError('CEP inválido. Ele tem 8 números.');
  if (address.region && !BRAZIL_STATES.has(address.region)) throw new PortalError('Estado inválido.');
  if (address.street.length > 120 || address.number.length > 20 || address.district.length > 120 || address.city.length > 120) {
    throw new PortalError('Endereço muito longo.');
  }
  return address;
}

export function parseEmail(raw: unknown): string {
  const email = string(raw, 120).toLowerCase();
  if (email.length > 120 || !/^[a-z0-9._%+-]+@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/.test(email)) throw new PortalError('E-mail inválido. Confira e tente de novo.');
  return email;
}

const NAME = /^\p{L}[\p{L}\p{M}'’. -]*$/u;

/** First and last name, both required. `name` alone is the whole name, as the pages before 2.34.4 sent it. */
function parseName(body: Record<string, unknown>): string {
  let first = string(body.first_name, 120), last = string(body.last_name, 120);
  if (body.first_name === undefined && body.last_name === undefined) {
    const [head, ...rest] = string(body.name, 120).split(' ');
    first = head!; last = rest.join(' ');
  }
  if (!NAME.test(first)) throw new PortalError('Escreva o seu nome, só com letras.');
  if (!NAME.test(last)) throw new PortalError('Escreva o seu sobrenome, só com letras.');
  const name = `${first} ${last}`;
  if (name.length > 120) throw new PortalError('Nome muito longo.');
  return name;
}

/** What the form sent, checked. An address or e-mail is dropped unless it is asked for. */
export function parseGuest(body: Record<string, unknown>, askAddress: boolean, askEmail: 'no' | 'if given' | 'yes' = 'no'): GuestData {
  return { name: parseName(body), cpf: parseCpf(body.cpf), phone: parsePhone(body.phone), address: askAddress ? parseAddress(body.address) : null,
    ...(askEmail === 'yes' || (askEmail === 'if given' && body.email) ? { email: parseEmail(body.email) } : {}) };
}

/** 123.456.789-09 as ***.456.789-**, for lists. */
export const maskCpf = (cpf: string): string => `***.${cpf.slice(3, 6)}.${cpf.slice(6, 9)}-**`;
/** "Marina Alves Costa" as "Marina C." */
export function shortName(name: string): string {
  const parts = name.split(' ');
  return parts.length > 1 ? `${parts[0]} ${parts.at(-1)![0]}.` : name;
}

export async function createRegistration(portalId: number, textId: number, data: GuestData, ip: string): Promise<{ id: number; token: string }> {
  const token = randomBytes(24).toString('base64url');
  const row = await queryOne<{ id: number }>(
    `INSERT INTO guest_registrations (portal_id, data_encrypted, cpf_hash, token_hash, text_id, accepted_ip)
     VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
    [portalId, encrypt(JSON.stringify(data)), await cpfHash(data.cpf), tokenHash(token), textId, ip.slice(0, 64)]);
  return { id: row!.id, token };
}

export const updateRegistration = async (id: number, data: GuestData): Promise<unknown> =>
  query(`UPDATE guest_registrations SET data_encrypted = $2, cpf_hash = $3 WHERE id = $1`, [id, encrypt(JSON.stringify(data)), await cpfHash(data.cpf)]);

/** The registration behind this phone's cookie, if it accepted the words in force. */
export async function registrationByToken(portalId: number, textId: number, token: unknown): Promise<{ id: number; cpf_hash: string; data_encrypted: string } | null> {
  if (typeof token !== 'string' || !/^[\w-]{32}$/.test(token)) return null;
  return queryOne(
    `SELECT id, cpf_hash, data_encrypted FROM guest_registrations
      WHERE portal_id = $1 AND text_id = $2 AND token_hash = $3 AND created_at > NOW() - INTERVAL '30 days'`,
    [portalId, textId, tokenHash(token)]);
}

export interface RegistrationRow {
  id: number; data_encrypted: string; text_id: number; accepted_ip: string | null; created_at: Date; last_access_at: Date;
}
export const guestData = (row: { data_encrypted: string }): GuestData => JSON.parse(decrypt(row.data_encrypted)) as GuestData;

// ─── What a guest asks about their own data ──────────────────────────────────

export const REQUEST_KINDS = ['acesso', 'correcao', 'exclusao', 'outro'] as const;
export interface RequestData { name: string; cpf: string; contact: string; message: string }

/** Days to answer: the shorter of what the law gives (LGPD, art. 19, II). */
export const ANSWER_DAYS = 15;

export async function createDataRequest(portalId: number, body: Record<string, unknown>): Promise<string> {
  const kind = REQUEST_KINDS.find((k) => k === body.kind);
  if (!kind) throw new PortalError('Escolha o que você quer pedir.');
  const data: RequestData = {
    name: parseName(body), cpf: parseCpf(body.cpf),
    contact: string(body.contact, 120).slice(0, 120), message: string(body.message, 1000).slice(0, 1000),
  };
  if (data.contact.length < 8) throw new PortalError('Informe um WhatsApp/celular ou e-mail para a resposta.');
  // Without look-alike characters: people copy it by hand.
  const protocol = Array.from(randomBytes(8), (b) => '23456789ABCDEFGHJKMNPQRSTUVWXYZ0'[b % 32]).join('');
  await query(
    `INSERT INTO guest_data_requests (portal_id, protocol, kind, data_encrypted, cpf_hash, due_at)
     VALUES ($1, $2, $3, $4, $5, NOW() + make_interval(days => $6))`,
    [portalId, protocol, kind, encrypt(JSON.stringify(data)), await cpfHash(data.cpf), ANSWER_DAYS]);
  return protocol;
}

// ─── The end of the retention time ───────────────────────────────────────────

/**
 * Delete what is past its portal's retention time: registrations (with their
 * accesses and connections), answered requests, and texts nobody left accepted.
 */
export async function purgeExpired(): Promise<number> {
  const months = `make_interval(months => (p.config->>'retention_months')::int)`;
  const gone = await query(
    `DELETE FROM guest_registrations r USING guest_portals p
      WHERE p.id = r.portal_id AND r.last_access_at < NOW() - ${months} RETURNING r.id`);
  await query(
    `DELETE FROM guest_data_requests q USING guest_portals p
      WHERE p.id = q.portal_id AND q.closed_at < NOW() - ${months}`);
  await query(
    `DELETE FROM guest_portal_texts t USING guest_portals p
      WHERE p.id = t.portal_id AND p.text_id IS DISTINCT FROM t.id AND t.created_at < NOW() - ${months}
        AND NOT EXISTS (SELECT 1 FROM guest_registrations r WHERE r.text_id = t.id)`);
  if (gone.length > 0) console.log(`[guest-portal] deleted ${gone.length} registration(s) past their retention time`);
  return gone.length;
}
