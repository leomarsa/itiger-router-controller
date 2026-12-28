import { randomBytes } from 'crypto';
import { query, queryOne } from '../../config/database';
import { DEFAULT_CONFIG, formatDocument, missingToOpen, PortalError, type PortalConfig } from './config';
import { explainsTime, fillText, withSale, withTime, withUsage } from './texts';

export const PORTAL_SETTINGS_KEY = 'guest_portal';
export interface PortalSettings { host: string; auto_certificate: boolean }

export interface PortalRouter { profile: string; server: string; html_directory: string; previous_directory: string; previous_login_by: string; dns_name: string; host: string; /** Which routerPages it has; absent on the first. */ pages?: number }
export interface Portal {
  id: number; device_id: number; public_id: string; enabled: boolean; config: PortalConfig; logo: string | null;
  text_id: number | null; router: PortalRouter | null; updated_at: Date;
}

export async function portalSettings(): Promise<PortalSettings> {
  const row = await queryOne<{ value: Partial<PortalSettings> }>(`SELECT value FROM app_settings WHERE key = $1`, [PORTAL_SETTINGS_KEY]);
  return { host: row?.value.host ?? '', auto_certificate: row?.value.auto_certificate === true };
}

// Fields added after a portal was saved take their default. The WhatsApp messages and the amount
// of data stay off there: guests of that page accepted texts that don't mention them.
const FIELDS_OF_SAVED: PortalConfig = { ...DEFAULT_CONFIG, pix_charge_whatsapp: false, pix_whatsapp: false, pix_warn: false, keep_usage: false };
const complete = (p: Portal | null): Portal | null => p && { ...p, config: { ...FIELDS_OF_SAVED, ...p.config } };

export const portalOf = async (deviceId: number): Promise<Portal | null> =>
  complete(await queryOne<Portal>(`SELECT * FROM guest_portals WHERE device_id = $1`, [deviceId]));

export const openPortal = async (publicId: string): Promise<Portal | null> =>
  complete(await queryOne<Portal>(`SELECT * FROM guest_portals WHERE public_id = $1 AND enabled`, [publicId]));

export const textOf = (id: number | null): Promise<{ id: number; terms: string; privacy: string; created_at: Date } | null> =>
  queryOne(`SELECT id, terms, privacy, created_at FROM guest_portal_texts WHERE id = $1`, [id]);

/** The two texts with this portal's own details in them. */
export function filledTexts(c: PortalConfig): { terms: string; privacy: string } {
  const values = {
    controller: c.controller, document: formatDocument(c.document), contact: c.contact, months: c.retention_months,
    askAddress: c.ask_address, addressPurpose: c.address_purpose, sellerAddress: c.seller_address, sendsCharge: c.pix_charge_whatsapp, whatsapp: c.pix_whatsapp, warns: c.pix_warn,
  };
  const privacy = c.keep_usage ? withUsage(c.privacy) : c.privacy;
  const terms = withTime(c.terms);
  return {
    terms: fillText(c.pix ? withSale('terms', terms) : terms, values), privacy: fillText(c.pix ? withSale('privacy', privacy) : privacy, values),
  };
}

/** Whether an open page still shows wording from before a change in the system: someone has to read the new one and save. */
export async function hasOldTexts(portal: Portal): Promise<boolean> {
  if (!portal.enabled) return false;
  const [now, next] = [await textOf(portal.text_id), filledTexts(portal.config)];
  return !now || now.terms !== next.terms || now.privacy !== next.privacy;
}

/** Open pages that sell but whose terms don't say yet how time online counts, so those plans are not offered there. */
export const pagesWithoutTimeTerms = async (): Promise<{ id: number; name: string }[]> =>
  (await query<{ id: number; name: string; terms: string | null }>(
    `SELECT d.id, d.name, t.terms FROM guest_portals p JOIN devices d ON d.id = p.device_id LEFT JOIN guest_portal_texts t ON t.id = p.text_id
      WHERE p.enabled AND d.hotspot_enabled AND (p.config->>'pix')::boolean ORDER BY d.name, d.id`))
    .filter((p) => !explainsTime(p.terms ?? undefined)).map(({ id, name }) => ({ id, name }));

/**
 * Save a portal. New wording becomes a new version, so what each guest
 * accepted stays on record; an open page needs someone to say they read it.
 */
export async function savePortal(
  deviceId: number, config: PortalConfig, logo: string | null, enabled: boolean, reviewed: boolean, username: string,
): Promise<Portal> {
  const current = await portalOf(deviceId);
  const texts = filledTexts(config);
  const last = await textOf(current?.text_id ?? null);
  const changed = !last || last.terms !== texts.terms || last.privacy !== texts.privacy;
  if (enabled) {
    const missing = missingToOpen(config);
    if (missing) throw new PortalError(missing);
    if (/\{\{\w+\}\}/.test(texts.terms + texts.privacy)) throw new PortalError('Há um campo entre chaves duplas que o sistema não conhece nos textos.');
    if ((changed || !current?.enabled) && !reviewed) throw new PortalError('Confirme que os textos de privacidade e os termos foram revisados.');
  }
  const row = await queryOne<{ id: number }>(
    `INSERT INTO guest_portals (device_id, public_id, enabled, config, logo) VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (device_id) DO UPDATE SET enabled = EXCLUDED.enabled, config = EXCLUDED.config, logo = EXCLUDED.logo, updated_at = NOW()
     RETURNING id`,
    // The page is for whoever is on the Wi-Fi; its address isn't guessable either.
    [deviceId, randomBytes(9).toString('base64url').replace(/[-_]/g, 'x'), enabled, JSON.stringify(config), logo]);
  if (enabled && changed) {
    const text = await queryOne<{ id: number }>(
      `INSERT INTO guest_portal_texts (portal_id, terms, privacy, created_by) VALUES ($1, $2, $3, $4) RETURNING id`,
      [row!.id, texts.terms, texts.privacy, username.slice(0, 150)]);
    await query(`UPDATE guest_portals SET text_id = $2 WHERE id = $1`, [row!.id, text!.id]);
  }
  return (await portalOf(deviceId))!;
}
