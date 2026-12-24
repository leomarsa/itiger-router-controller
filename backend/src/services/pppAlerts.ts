/**
 * PPP concentrator alerts, every minute, from what the polls stored:
 *  - many clients gone at once (the rule's threshold is a percentage of the
 *    most there were in the last 10 minutes);
 *  - a client someone chose to watch is off for the threshold, in minutes, and
 *    when it comes back. One the billing system turned off doesn't count.
 * A router that isn't answering has its own offline alert, so nothing is said
 * from an old reading.
 */
import { query } from '../config/database';
import { alertService } from './AlertService';
import { massDrop, DEFAULT_MASS_DROP_PERCENT } from '../utils/ppp';

export const DEFAULT_USER_DOWN_MINUTES = 2;
const FRESH = `c.sessions_read_at > NOW() - INTERVAL '3 minutes'`;

export async function checkPpp(): Promise<void> {
  await checkMassDrop();
  await checkWatchedDown();
  await checkWatchedUp();
}

async function checkMassDrop(): Promise<void> {
  const rule = await alertService.getRule('ppp_mass_drop');
  if (!rule?.enabled) return;
  const percent = rule.threshold && rule.threshold > 0 ? Math.min(100, rule.threshold) : DEFAULT_MASS_DROP_PERCENT;
  const rows = await query<{ device_id: number; device_name: string; peak: number; online: number }>(
    `SELECT c.device_id, d.name AS device_name, MAX(s.online)::int AS peak, (ARRAY_AGG(s.online ORDER BY s.at DESC))[1]::int AS online
       FROM ppp_concentrators c JOIN devices d ON d.id = c.device_id
       JOIN ppp_samples s ON s.device_id = c.device_id AND s.at > c.sessions_read_at - INTERVAL '10 minutes'
      WHERE ${FRESH} AND d.status <> 'disabled'
      GROUP BY c.device_id, d.name`);
  for (const r of rows) {
    const drop = massDrop(r.peak, r.online, percent);
    if (!drop) continue;
    const name = r.device_name.trim();
    await alertService.dispatch('ppp_mass_drop',
      `${drop.lost} of ${r.peak} PPP clients on ${name} disconnected within 10 minutes (${drop.percent}%). ${r.online} still connected.`,
      { deviceId: r.device_id, deviceName: name });
  }
}

interface WatchedRow { device_id: number; device_name: string; name: string; comment: string | null; minutes: number | null }
const label = (u: WatchedRow) => (u.comment ? `${u.name} (${u.comment})` : u.name);

async function checkWatchedDown(): Promise<void> {
  const rule = await alertService.getRule('ppp_user_down');
  if (!rule?.enabled) return;
  const minutes = rule.threshold && rule.threshold > 0 ? rule.threshold : DEFAULT_USER_DOWN_MINUTES;
  // Marked in the same statement, so an outage is reported once.
  const rows = await query<WatchedRow>(
    `UPDATE ppp_users u SET down_alerted_at = NOW()
       FROM ppp_concentrators c JOIN devices d ON d.id = c.device_id
      WHERE c.device_id = u.device_id AND ${FRESH} AND d.status <> 'disabled'
        AND u.watched AND NOT u.disabled AND u.down_alerted_at IS NULL
        AND u.offline_since < NOW() - ($1 || ' minutes')::interval
      RETURNING u.device_id, d.name AS device_name, u.name, u.comment, (EXTRACT(EPOCH FROM NOW() - u.offline_since) / 60)::int AS minutes`,
    [String(minutes)]);
  for (const u of rows) {
    const name = u.device_name.trim();
    await alertService.dispatch('ppp_user_down', `PPP client ${label(u)} on ${name} has been disconnected for ${u.minutes} min.`,
      { deviceId: u.device_id, deviceName: name, cooldownKey: `ppp_user_down:${u.device_id}:${u.name}` });
  }
}

async function checkWatchedUp(): Promise<void> {
  const rows = await query<WatchedRow>(
    `UPDATE ppp_users u SET down_alerted_at = NULL FROM devices d
      WHERE d.id = u.device_id AND u.down_alerted_at IS NOT NULL AND u.offline_since IS NULL
      RETURNING u.device_id, d.name AS device_name, u.name, u.comment, NULL::int AS minutes`);
  for (const u of rows) {
    const name = u.device_name.trim();
    await alertService.dispatch('ppp_user_up', `PPP client ${label(u)} on ${name} is connected again.`,
      { deviceId: u.device_id, deviceName: name, cooldownKey: `ppp_user_up:${u.device_id}:${u.name}` });
  }
}
