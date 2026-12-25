/**
 * Point-to-point link alerts, every minute, from what the polls stored:
 *  - a link down for the threshold, in minutes, and up again;
 *  - an end hearing the other this many dB below its usual signal, averaged
 *    over 10 minutes (long links are weak by nature, so no fixed limit works);
 *  - an end whose best transmit rate in 15 minutes is this percentage below
 *    its usual one. The best, because an idle radio drops to a slow rate.
 * Each problem is told once until it is over.
 */
import { query } from '../config/database';
import { isDeviceInMaintenance } from '../routes/maintenanceWindows';
import { rateLoss, signalLoss, type Side, type UsualBySide } from '../utils/ptp';
import { alertService, type AlertContext, type AlertEventType } from './AlertService';
import { fit } from '../utils/fit';

export const DEFAULT_LINK_DOWN_MINUTES = 2;
export const DEFAULT_SIGNAL_LOSS_DB = 8;
export const DEFAULT_RATE_LOSS_PERCENT = 50;

interface LinkRow {
  id: number; nickname: string | null; ap_mac: string | null; station_mac: string;
  ap_device_id: number | null; ap_name: string | null; ap_site: number | null;
  station_device_id: number | null; station_name: string | null; station_site: number | null;
}
const ROW = `l.id, l.nickname, l.ap_mac, l.station_mac, l.ap_device_id, a.name AS ap_name, a.site_id AS ap_site,
             l.station_device_id, s.name AS station_name, s.site_id AS station_site`;
const ENDS = `LEFT JOIN devices a ON a.id = l.ap_device_id LEFT JOIN devices s ON s.id = l.station_device_id`;
/** Read lately by an end that answers, and not switched off in the panel. */
const FRESH = `GREATEST((l.ap_reading->>'at')::timestamptz, (l.station_reading->>'at')::timestamptz) > NOW() - INTERVAL '3 minutes'
             AND COALESCE(a.status, '') <> 'disabled' AND COALESCE(s.status, '') <> 'disabled'`;

const endName = (l: LinkRow, side: Side) => (side === 'ap' ? l.ap_name?.trim() || l.ap_mac || '?' : l.station_name?.trim() || l.station_mac);
function nameOf(l: LinkRow): string {
  const ends = `${endName(l, 'ap')} ↔ ${endName(l, 'station')}`;
  return l.nickname ? `${l.nickname} (${ends})` : ends;
}

/**
 * The message names both ends, so with the ends in different sites it is about
 * no single one: it goes to whoever receives every site.
 */
async function tell(type: AlertEventType, l: LinkRow, message: string, key = ''): Promise<void> {
  const ids = [l.station_device_id, l.ap_device_id].filter((id): id is number => id !== null);
  // The alert service only knows one device; work on either end silences the link.
  for (const id of ids) if (await isDeviceInMaintenance(id).catch(() => false)) return;
  const across = ids.length === 2 && l.ap_site !== l.station_site;
  const place: AlertContext = across ? { siteId: null } : { deviceId: ids[0] };
  await alertService.dispatch(type, message, { ...place, deviceName: fit(nameOf(l), 255)!, cooldownKey: `${type}:${l.id}${key}` });
}

const limit = (threshold: number | null | undefined, fallback: number) => (threshold && threshold > 0 ? threshold : fallback);

export async function checkPtp(): Promise<void> {
  await checkDown();
  await checkUp();
  await checkLoss('signal');
  await checkLoss('rate');
}

async function checkDown(): Promise<void> {
  const rule = await alertService.getRule('ptp_link_down');
  if (!rule?.enabled) return;
  const rows = await query<LinkRow & { minutes: number }>(
    `UPDATE ptp_links t SET down_alerted_at = NOW() FROM (
       SELECT ${ROW}, (EXTRACT(EPOCH FROM NOW() - l.changed_at) / 60)::int AS minutes FROM ptp_links l ${ENDS}
        WHERE ${FRESH} AND l.watched AND NOT l.up AND l.down_alerted_at IS NULL AND l.changed_at < NOW() - ($1 || ' minutes')::interval) x
      WHERE t.id = x.id RETURNING x.*`, [String(limit(rule.threshold, DEFAULT_LINK_DOWN_MINUTES))]);
  for (const l of rows) await tell('ptp_link_down', l, `Wireless link ${nameOf(l)} has been down for ${l.minutes} min.`);
}

async function checkUp(): Promise<void> {
  const rows = await query<LinkRow>(
    `UPDATE ptp_links t SET down_alerted_at = NULL FROM (
       SELECT ${ROW} FROM ptp_links l ${ENDS} WHERE l.up AND l.down_alerted_at IS NOT NULL) x
      WHERE t.id = x.id RETURNING x.*`);
  for (const l of rows) await tell('ptp_link_up', l, `Wireless link ${nameOf(l)} is up again.`);
}

type LossRow = LinkRow & { side: Side; now: number | null; usual: UsualBySide; alerted: Partial<Record<string, boolean>> | null };

async function checkLoss(what: 'signal' | 'rate'): Promise<void> {
  const type = what === 'signal' ? 'ptp_signal_low' : 'ptp_rate_low';
  const rule = await alertService.getRule(type);
  if (!rule?.enabled) return;
  const most = limit(rule.threshold, what === 'signal' ? DEFAULT_SIGNAL_LOSS_DB : DEFAULT_RATE_LOSS_PERCENT);
  const rows = await query<LossRow>(
    `SELECT ${ROW}, l.usual, l.alerted, m.side, m.now::float8 AS now FROM ptp_links l ${ENDS}
       JOIN LATERAL (SELECT side, ${what === 'signal' ? 'AVG(signal_dbm)' : 'MAX(tx_rate_mbps)'} AS now FROM ptp_samples p
                      WHERE p.link_id = l.id AND p.at > NOW() - INTERVAL '${what === 'signal' ? 10 : 15} minutes'
                      GROUP BY side HAVING COUNT(*) >= 5) m ON TRUE
      WHERE ${FRESH} AND l.up AND l.watched AND l.usual IS NOT NULL`);
  for (const l of rows) {
    const usual = l.usual[l.side]?.[what];
    const loss = what === 'signal' ? signalLoss(usual, l.now) : rateLoss(usual, l.now);
    if (loss === null) continue;
    const key = `${what}:${l.side}`;
    const told = !!l.alerted?.[key];
    // Over at half the limit, so a value on the edge doesn't repeat it.
    if (told ? loss > most / 2 : loss < most) continue;
    await query(`UPDATE ptp_links SET alerted = COALESCE(alerted, '{}') || jsonb_build_object($2::text, $3::boolean) WHERE id = $1`, [l.id, key, !told]);
    if (told) continue;
    const end = endName(l, l.side);
    await tell(type, l, what === 'signal'
      ? `Wireless link ${nameOf(l)}: signal at ${end} is ${Math.round(l.now!)} dBm, ${Math.round(loss)} dB below its usual ${Math.round(usual!)} dBm.`
      : `Wireless link ${nameOf(l)}: ${end} is transmitting at ${Math.round(l.now!)} Mbps, ${loss}% below its usual ${Math.round(usual!)} Mbps.`, `:${l.side}`);
  }
}
