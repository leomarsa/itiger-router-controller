import type { Device } from '../types';
import { formatCoords, geocodeAddress, parseCoords } from './geocode';

/**
 * Where a device is installed and who to call there, as typed in Add Device,
 * Edit Device and Physical Details. Every field is optional. Texts here are
 * ours, so they are written in Portuguese, not translated from upstream's.
 */
export interface SiteDetailsForm {
  address: string;
  /** "latitude, longitude", as copied from most map sites. */
  coords: string;
  contactName: string;
  whatsapp: string;
  email: string;
}

export type SiteDetailsPayload = Pick<Device,
  'location_address' | 'location_lat' | 'location_lng' | 'contact_name' | 'contact_whatsapp' | 'contact_email'>;

export function siteDetailsForm(d?: Partial<Device>): SiteDetailsForm {
  return {
    address: d?.location_address ?? '',
    coords: d?.location_lat != null && d.location_lng != null ? formatCoords(Number(d.location_lat), Number(d.location_lng)) : '',
    contactName: d?.contact_name ?? '',
    whatsapp: formatPhone(d?.contact_whatsapp),
    email: d?.contact_email ?? '',
  };
}

/** Digits with the country code, as people write them: +55 (65) 99999-1234. */
export function formatPhone(digits: string | null | undefined): string {
  if (!digits) return '';
  const br = /^55(\d{2})(\d{4,5})(\d{4})$/.exec(digits);
  return br ? `+55 (${br[1]}) ${br[2]}-${br[3]}` : `+${digits}`;
}

/** What to fix, by field; the server checks again. */
export function siteDetailsErrors(f: SiteDetailsForm): Partial<Record<keyof SiteDetailsForm, string>> {
  return {
    ...(parseCoords(f.coords) ? {} : { coords: 'Use latitude e longitude, como -15.6010, -56.0974.' }),
    ...contactErrors(f),
  };
}

/** The same for a WhatsApp and an email alone, as on a user. Both may be blank. */
export function contactErrors(f: { whatsapp: string; email: string }): { whatsapp?: string; email?: string } {
  const out: { whatsapp?: string; email?: string } = {};
  const phone = f.whatsapp.replace(/[\s().-]/g, '');
  if (phone && !/^\+?\d{10,15}$/.test(phone)) out.whatsapp = 'Use DDD e número, como 65 99999-1234.';
  const email = f.email.trim();
  if (email && !/^[^\s@,;<>]+@[^\s@,;<>.]+(?:\.[^\s@,;<>.]+)+$/.test(email)) out.email = 'Use o formato nome@empresa.com.br.';
  return out;
}

export const NOT_FOUND_NOTE =
  'O endereço foi salvo, mas não foi encontrado no mapa, então o equipamento ficou sem posição. Informe as coordenadas ou escolha o ponto no mapa.';

/**
 * What to save. The position in the form is always the one saved; only when
 * there is none is a new address looked up, so an exact GPS position is never
 * replaced by a street's.
 */
export async function siteDetailsPayload(
  f: SiteDetailsForm, saved: SiteDetailsForm, mapsEnabled: boolean,
): Promise<{ payload: SiteDetailsPayload; note: string }> {
  const typed = parseCoords(f.coords);
  let pin = typed && !('empty' in typed) ? typed : null;
  const address = f.address.trim();
  let note = '';
  if (!pin && mapsEnabled && address && address !== saved.address.trim()) {
    pin = await geocodeAddress(address);
    if (!pin) note = NOT_FOUND_NOTE;
  }
  return {
    payload: {
      location_address: address || null,
      location_lat: pin?.lat ?? null,
      location_lng: pin?.lng ?? null,
      contact_name: f.contactName.trim() || null,
      contact_whatsapp: f.whatsapp.trim() || null,
      contact_email: f.email.trim() || null,
    },
    note,
  };
}
