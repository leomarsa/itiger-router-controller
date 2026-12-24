import { normalizeNumber, WhatsAppInputError } from '../services/whatsapp/config';

/**
 * Where a device is installed and who to call there: address, coordinates and
 * a contact. All of it is optional, and shared by adding a device, editing it
 * and its Physical Details card.
 *
 * As in the WhatsApp module, what people read here is in Portuguese.
 */
export type SiteDetails = Partial<{
  location_address: string | null;
  location_lat: number | null;
  location_lng: number | null;
  contact_name: string | null;
  contact_whatsapp: string | null;
  contact_email: string | null;
}>;

/** The columns, in the order they are written. Column names in SQL come from here only. */
export const SITE_DETAIL_FIELDS = [
  'location_address', 'location_lat', 'location_lng', 'contact_name', 'contact_whatsapp', 'contact_email',
] as const satisfies readonly (keyof SiteDetails)[];

const MAX_ADDRESS = 500;
const MAX_NAME = 120;
/** Enough to catch a slip; only a message sent there proves an address. */
const EMAIL = /^[^\s@,;<>]+@[^\s@,;<>.]+(?:\.[^\s@,;<>.]+)+$/;

export class SiteDetailsError extends Error {}

const blank = (v: unknown) => v === null || v === undefined || (typeof v === 'string' && v.trim() === '');

function text(v: unknown, max: number, label: string): string | null {
  if (blank(v)) return null;
  if (typeof v !== 'string') throw new SiteDetailsError(`${label}: valor inválido.`);
  const t = v.trim();
  if (t.length > max) throw new SiteDetailsError(`${label}: no máximo ${max} caracteres.`);
  return t;
}

function degrees(v: unknown, limit: number): number | null {
  if (blank(v)) return null;
  const n = typeof v === 'number' || typeof v === 'string' ? Number(v) : NaN;
  if (!Number.isFinite(n) || Math.abs(n) > limit) {
    throw new SiteDetailsError('Coordenadas inválidas. Use latitude e longitude, como -15.6010, -56.0974.');
  }
  return n;
}

/**
 * The details named in a request body. A field left out is left out of the
 * result too (unchanged); a blank one is null (cleared).
 */
export function parseSiteDetails(body: unknown): SiteDetails {
  const b = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
  const out: SiteDetails = {};
  if (b.location_address !== undefined) out.location_address = text(b.location_address, MAX_ADDRESS, 'Endereço');
  if (b.location_lat !== undefined || b.location_lng !== undefined) {
    out.location_lat = degrees(b.location_lat, 90);
    out.location_lng = degrees(b.location_lng, 180);
    // Half a position is a mistake, not a place.
    if ((out.location_lat === null) !== (out.location_lng === null)) {
      throw new SiteDetailsError('Informe a latitude e a longitude juntas.');
    }
  }
  if (b.contact_name !== undefined) out.contact_name = text(b.contact_name, MAX_NAME, 'Contato');
  if (b.contact_whatsapp !== undefined) out.contact_whatsapp = whatsapp(b.contact_whatsapp);
  if (b.contact_email !== undefined) {
    const email = text(b.contact_email, 254, 'E-mail');
    if (email !== null && !EMAIL.test(email)) throw new SiteDetailsError('E-mail inválido. Use o formato nome@empresa.com.br.');
    out.contact_email = email;
  }
  return out;
}

function whatsapp(v: unknown): string | null {
  const raw = text(v, 40, 'WhatsApp');
  if (raw === null) return null;
  try {
    const number = normalizeNumber(raw);
    // A group is fine for alerts, but it isn't a person to call.
    if (/^\d+$/.test(number)) return number;
  } catch (err) {
    if (!(err instanceof WhatsAppInputError)) throw err;
    throw new SiteDetailsError(err.message);
  }
  throw new SiteDetailsError('Informe o número de uma pessoa, não o de um grupo.');
}

/** `col = $n` for each given detail, adding its value to `params`. */
export function siteDetailSets(details: SiteDetails, params: unknown[]): string[] {
  return SITE_DETAIL_FIELDS.filter((f) => details[f] !== undefined).map((f) => {
    params.push(details[f]);
    return `${f} = $${params.length}`;
  });
}

/** Only what was filled in: adding a device over an existing record must not clear its details. */
export function filledDetails(details: SiteDetails): SiteDetails {
  return Object.fromEntries(Object.entries(details).filter(([, v]) => v !== null)) as SiteDetails;
}
