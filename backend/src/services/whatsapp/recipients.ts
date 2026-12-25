import { query } from '../../config/database';
import type { Recipient } from './config';

/** A recipient as it is now: a panel account with the name, number and sites it has at this moment. */
export interface ResolvedRecipient extends Recipient {
  /** The sites a limited account may see; null when it reaches every site, and for people without an account. */
  access_site_ids: number[] | null;
}

/** What an alert is about, to know its site. */
export interface AlertPlace { deviceId?: number; siteId?: number | null }

/**
 * Fill in the accounts among the recipients. An account that was deleted drops
 * out, and one without a WhatsApp number has an empty `number`.
 */
export async function resolveRecipients(recipients: Recipient[]): Promise<ResolvedRecipient[]> {
  const ids = recipients.flatMap((r) => r.user_id ?? []);
  const accounts = ids.length === 0 ? [] : await query<{
    id: number; username: string; whatsapp: string | null; limited: boolean; site_ids: number[];
  }>(
    // The same rule as loadSiteRoles: any site or group role limits the account, even to nothing.
    `SELECT u.id, u.username, u.whatsapp,
            EXISTS (SELECT 1 FROM user_site_roles r WHERE r.user_id = u.id)
              OR EXISTS (SELECT 1 FROM user_group_roles g WHERE g.user_id = u.id) AS limited,
            ARRAY(SELECT r.site_id FROM user_site_roles r WHERE r.user_id = u.id
                  UNION SELECT s.id FROM user_group_roles g JOIN sites s ON s.group_id = g.group_id WHERE g.user_id = u.id) AS site_ids
       FROM users u WHERE u.id = ANY($1::int[])`, [ids]);
  const byId = new Map(accounts.map((a) => [a.id, a]));
  return recipients.flatMap((r) => {
    if (r.user_id === undefined) return [{ ...r, access_site_ids: null }];
    const account = byId.get(r.user_id);
    return account
      ? [{ ...r, name: account.username, number: account.whatsapp ?? '', access_site_ids: account.limited ? account.site_ids : null }]
      : [];
  });
}

/** The site an alert is about, or null when it is about the whole system. */
export async function siteOf(place: AlertPlace): Promise<number | null> {
  if (place.siteId !== undefined) return place.siteId;
  if (place.deviceId === undefined) return null;
  const rows = await query<{ site_id: number | null }>(`SELECT site_id FROM devices WHERE id = $1`, [place.deviceId]);
  return rows[0]?.site_id ?? null;
}

/**
 * Whether a recipient gets the alerts of a site. An account limited to some
 * sites never hears about the others, whatever was chosen here. Alerts about
 * the whole system (null) go to those with no limit at all.
 */
export function receives(r: Pick<ResolvedRecipient, 'site_ids' | 'access_site_ids'>, siteId: number | null): boolean {
  return [r.site_ids, r.access_site_ids].every((sites) => sites === null || (siteId !== null && sites.includes(siteId)));
}
