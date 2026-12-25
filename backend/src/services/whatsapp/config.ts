import { stripTrailingSlashes } from '../../utils/trailingSlashes';

/**
 * Settings of the WhatsApp module, kept in the `evolution` alert channel so its
 * key is encrypted, backed up and re-keyed with the other channels' secrets.
 *
 * What people read in this module (errors and messages) is in Portuguese,
 * unlike the rest of the backend: it is ours, and upstream has no version of it.
 */
export interface Recipient {
  name: string;
  /** Digits with the country code, or a group id (`...@g.us`). */
  number: string;
  enabled: boolean;
  /** A panel account. Its name and number are read from the account when used, so they are empty here. */
  user_id?: number;
  /** The sites whose alerts this one gets; null is every site, including ones added later. */
  site_ids: number[] | null;
}

export interface WhatsAppConfig {
  server_url: string;
  instance: string;
  api_key: string;
  recipients: Recipient[];
  /** Text per alert type. `default` serves the types without their own. */
  templates: Record<string, string>;
}

export const MAX_RECIPIENTS = 50;
export const MAX_TEMPLATE = 2000;

/** Something the person can fix; the message is shown to them as it is. */
export class WhatsAppInputError extends Error {}

/**
 * One recipient as Evolution API expects it. Without a "+", a number of 10 or
 * 11 digits is a Brazilian one with only its area code, so 55 goes in front.
 */
export function normalizeNumber(raw: string): string {
  const text = raw.trim();
  if (/^[\d-]{5,40}@g\.us$/.test(text)) return text;
  const digits = text.replace(/[\s().-]/g, '');
  if (!/^\+?\d{10,15}$/.test(digits)) {
    throw new WhatsAppInputError(`Número de WhatsApp inválido: ${text.slice(0, 40) || '(vazio)'}. Use DDD e número, como 65 99999-1234.`);
  }
  if (digits.startsWith('+')) return digits.slice(1);
  return digits.length <= 11 ? `55${digits}` : digits;
}

export function parseServerUrl(raw: unknown): string {
  const server = stripTrailingSlashes(typeof raw === 'string' ? raw.trim() : '');
  if (!server) throw new WhatsAppInputError('Informe o endereço do servidor da Evolution API.');
  let url: URL;
  try {
    url = new URL(server);
  } catch {
    throw new WhatsAppInputError('O endereço do servidor é inválido. Ele começa com http:// ou https://.');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new WhatsAppInputError('O endereço do servidor deve começar com http:// ou https://.');
  }
  if (url.username || url.password || url.search || url.hash) {
    throw new WhatsAppInputError('Informe só o endereço do servidor, sem usuário, senha ou parâmetros.');
  }
  return server;
}

const isId = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v > 0 && v <= 2_147_483_647;

/** An empty list is kept: it is what is left when a recipient's only site is deleted, and it must not become "every site". */
function parseSiteIds(raw: unknown): number[] | null {
  if (raw === undefined || raw === null) return null;
  if (!Array.isArray(raw) || raw.length > 10_000 || !raw.every(isId)) throw new WhatsAppInputError('A lista de sites do destinatário é inválida.');
  return [...new Set(raw)];
}

export function parseRecipients(raw: unknown): Recipient[] {
  if (!Array.isArray(raw)) throw new WhatsAppInputError('A lista de destinatários é inválida.');
  if (raw.length > MAX_RECIPIENTS) throw new WhatsAppInputError(`São no máximo ${MAX_RECIPIENTS} destinatários.`);
  const seen = new Set<string | number>();
  return raw.map((entry: unknown) => {
    const r = (entry && typeof entry === 'object' ? entry : {}) as Record<string, unknown>;
    const common = { enabled: r.enabled !== false, site_ids: parseSiteIds(r.site_ids) };
    if (r.user_id !== undefined && r.user_id !== null) {
      const id = r.user_id;
      if (!isId(id)) throw new WhatsAppInputError('O usuário escolhido é inválido.');
      if (seen.has(id)) throw new WhatsAppInputError('Um usuário está repetido na lista.');
      seen.add(id);
      return { name: '', number: '', user_id: id, ...common };
    }
    const number = normalizeNumber(typeof r.number === 'string' ? r.number : '');
    if (seen.has(number)) throw new WhatsAppInputError(`O número ${number} está repetido.`);
    seen.add(number);
    const name = typeof r.name === 'string' ? r.name.trim().slice(0, 100) : '';
    return { name: name || number, number, ...common };
  });
}

export function parseTemplates(raw: unknown, events: ReadonlySet<string>): Record<string, string> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new WhatsAppInputError('Os textos das mensagens são inválidos.');
  const out: Array<[string, string]> = [];
  for (const [key, value] of Object.entries(raw)) {
    if ((key !== 'default' && !events.has(key)) || typeof value !== 'string' || !value.trim()) continue;
    if (value.length > MAX_TEMPLATE) throw new WhatsAppInputError(`Cada texto tem no máximo ${MAX_TEMPLATE} caracteres.`);
    out.push([key, value]);
  }
  return Object.fromEntries(out);
}

/** The saved settings, with anything missing filled in. */
export function readConfig(raw: Record<string, unknown>): WhatsAppConfig {
  const text = (v: unknown) => (typeof v === 'string' ? v : '');
  return {
    server_url: text(raw.server_url),
    instance: text(raw.instance),
    api_key: text(raw.api_key),
    recipients: Array.isArray(raw.recipients)
      // Saved before sites could be chosen: every site.
      ? (raw.recipients as Recipient[]).map((r) => ({ ...r, site_ids: r.site_ids ?? null })) : [],
    templates: raw.templates && typeof raw.templates === 'object' ? (raw.templates as Record<string, string>) : {},
  };
}
