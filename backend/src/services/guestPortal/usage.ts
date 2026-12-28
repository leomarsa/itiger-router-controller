import { query, queryOne } from '../../config/database';
import type { DeviceCollector } from '../mikrotik/DeviceCollector';
import { pageAt } from '../../utils/paging';
import { rosDurationSeconds } from '../../utils/rosDuration';
import { PortalError } from './config';
import { cpfHash, guestData, shortName } from './registrations';

/**
 * How much of each access was used and how much is left.
 *
 * A login disappears from the router some time after it ends, so what it was
 * worth is copied to guest_accesses while it is there. The time online and the
 * data come from guest_connections. The minutes to pay a Pix are left out: they
 * are not something the guest got.
 */
export const USAGE_STATES = ['online', 'active', 'unused', 'ended'] as const;
export type UsageState = (typeof USAGE_STATES)[number];

export interface Usage {
  id: number; registration_id: number; device_id: number; place: string; name: string;
  code: string; kind: 'pix' | 'free' | 'voucher'; plan: string | null; state: UsageState;
  started_at: Date | null; last_seen_at: Date | null;
  /** When it ends on the clock, or until when its time online can be used; null with no such date, or before the first login. */
  ends_at: Date | null;
  total_seconds: number | null;
  /** Only for what counts the time online. */
  left_seconds: number | null;
  online_seconds: number; connections: number;
  /** Null when the page's notice doesn't mention it, so it wasn't kept. */
  downloaded: number | null; uploaded: number | null;
  total_bytes: number | null; left_bytes: number | null;
}
export interface UsageTotals { accesses: number; online: number; online_seconds: number; downloaded: number; uploaded: number;
  /** How many there are of each, whichever one is being looked at. */
  states: Record<UsageState, number>;
}

// ─── What each login is worth ────────────────────────────────────────────────

/** The deadlines the manager keeps, on the accesses that use them. Needs no router. */
export const noteDeadlines = (): Promise<unknown> => query(
  `UPDATE guest_accesses a SET ends_at = LEAST(v.expires_at, v.expired_at), total_seconds = COALESCE(v.online_seconds, v.valid_seconds, a.total_seconds),
          left_seconds = COALESCE(a.left_seconds, v.online_seconds)
     FROM guest_registrations r, guest_portals p, hotspot_vouchers v
    WHERE r.id = a.registration_id AND p.id = r.portal_id AND v.device_id = p.device_id AND v.name = a.username
      AND (a.ends_at, a.total_seconds, a.left_seconds) IS DISTINCT FROM
          (LEAST(v.expires_at, v.expired_at), COALESCE(v.online_seconds, v.valid_seconds, a.total_seconds), COALESCE(a.left_seconds, v.online_seconds))`);

/** The limits only the router counts: time online, and data. For logins in use now or a moment ago. */
export async function noteRouterLimits(
  portalId: number, deviceId: number, collector: DeviceCollector, active: Record<string, string>[], names: string[], keepData: boolean,
): Promise<void> {
  if (names.length === 0) return;
  const wanted = new Set(names);
  const clock = new Set((await query<{ name: string }>(
    `SELECT name FROM hotspot_vouchers WHERE device_id = $1 AND name = ANY($2::text[]) AND online_seconds IS NULL`, [deviceId, names])).map((v) => v.name));
  for (const user of await collector.getHotspotUserLimits()) {
    const name = user['name'] ?? '';
    const limit = clock.has(name) ? null : rosDurationSeconds(user['limit-uptime']) || null;
    const bytes = keepData ? Number(user['limit-bytes-total'] ?? 0) || null : null;
    if (!wanted.has(name) || (!limit && !bytes)) continue;
    // The router adds a session to the user only when it ends.
    const now = active.filter((a) => a['user'] === name);
    const seconds = now.reduce((n, a) => n + (rosDurationSeconds(a['uptime']) ?? 0), rosDurationSeconds(user['uptime']) ?? 0);
    const data = [user, ...now].reduce((n, a) => n + Number(a['bytes-in'] ?? 0) + Number(a['bytes-out'] ?? 0), 0);
    await query(
      `UPDATE guest_accesses SET total_seconds = COALESCE($3, total_seconds), left_seconds = $4, total_bytes = $5, left_bytes = $6
        WHERE username = $2 AND registration_id IN (SELECT id FROM guest_registrations WHERE portal_id = $1)`,
      [portalId, name, limit, limit && Math.max(0, limit - seconds), bytes, bytes && Math.max(0, bytes - data)]);
  }
}

// ─── Reading it ──────────────────────────────────────────────────────────────

// One row for each login of each registration, however many times they came back with it.
// $1 are the devices and $2 one registration, or null for all.
const ROWS = `WITH logins AS (
    SELECT a.registration_id, a.username, p.device_id, MAX(a.id) AS id, MIN(a.created_at) AS created_at, array_agg(a.id) AS ids,
           bool_or(a.kind = 'pix') AS pix, bool_or(a.kind = 'free') AS free, MAX(a.ends_at) AS ends_at, MAX(a.total_seconds) AS total_seconds,
           MIN(a.left_seconds) AS left_seconds, MAX(a.total_bytes) AS total_bytes, MIN(a.left_bytes) AS left_bytes
      FROM guest_accesses a JOIN guest_registrations r ON r.id = a.registration_id JOIN guest_portals p ON p.id = r.portal_id
     WHERE a.kind <> 'pay' AND p.device_id = ANY($1::int[]) AND ($2::int IS NULL OR r.id = $2)
     GROUP BY a.registration_id, a.username, p.device_id),
  used AS (
    SELECT l.*, c.* FROM logins l CROSS JOIN LATERAL (
      SELECT MIN(c.started_at) AS started_at, MAX(c.last_seen_at) AS last_seen_at, COUNT(*)::int AS connections,
             COALESCE(bool_or(c.ended_at IS NULL AND c.last_seen_at > NOW() - INTERVAL '3 minutes'), FALSE) AS online,
             COALESCE(SUM(EXTRACT(EPOCH FROM c.last_seen_at - c.started_at)), 0)::float8 AS online_seconds,
             SUM(c.downloaded)::float8 AS downloaded, SUM(c.uploaded)::float8 AS uploaded
        FROM guest_connections c WHERE c.access_id = ANY(l.ids)) c),
  accesses AS (
    SELECT u.*, CASE WHEN u.online THEN 'online'
        WHEN u.ends_at <= NOW() OR u.left_seconds <= 0 OR u.left_bytes <= 0 THEN 'ended'
        -- Made here with a deadline, and gone before that was noted.
        WHEN (u.pix OR u.free) AND u.total_seconds IS NULL AND u.created_at < NOW() - INTERVAL '10 minutes' THEN 'ended'
        WHEN u.started_at IS NULL THEN 'unused' ELSE 'active' END AS state
      FROM used u
     -- A code that was typed and never got anyone in may not even exist.
     WHERE u.pix OR u.free OR u.started_at IS NOT NULL OR u.total_seconds IS NOT NULL OR u.ends_at IS NOT NULL)`;
const COLUMNS = `u.id, u.registration_id, u.device_id, d.name AS place, r.data_encrypted, u.username AS code,
    CASE WHEN u.pix THEN 'pix' WHEN u.free THEN 'free' ELSE 'voucher' END AS kind,
    (SELECT g.plan->>'name' FROM guest_purchases g WHERE g.device_id = u.device_id AND g.code = u.username LIMIT 1) AS plan,
    u.state, u.started_at, u.last_seen_at, u.ends_at, u.total_seconds, u.left_seconds, u.online_seconds, u.connections, u.downloaded, u.uploaded,
    u.total_bytes::float8 AS total_bytes, u.left_bytes::float8 AS left_bytes
  FROM accesses u JOIN guest_registrations r ON r.id = u.registration_id JOIN devices d ON d.id = u.device_id`;

type Row = Omit<Usage, 'name'> & { data_encrypted: string };
const named = ({ data_encrypted, ...row }: Row): Usage => ({ ...row, name: shortName(guestData({ data_encrypted }).name) });

/** Everything one guest used, for their registration. */
export const usageOf = async (deviceId: number, registrationId: number): Promise<Usage[]> =>
  (await query<Row>(`${ROWS} SELECT ${COLUMNS} ORDER BY u.id DESC LIMIT 200`, [[deviceId], registrationId])).map(named);

/** One page of accesses on these devices, the newest first, with the totals of the filter. */
export async function listUsage(devices: number[], body: Record<string, unknown>): Promise<{ rows: Usage[]; page: number; totals: UsageTotals; byCpf: boolean }> {
  const bad = () => new PortalError('Filtro inválido. Atualize a página.');
  const { from, device_id: device, state, text } = body;
  const since = from === null || from === undefined ? null : new Date(typeof from === 'string' ? from : NaN);
  if (since && Number.isNaN(since.getTime())) throw bad();
  if (device !== null && device !== undefined && !devices.includes(device as number)) throw bad();
  if (state && !USAGE_STATES.includes(state as UsageState)) throw bad();
  if (text !== undefined && typeof text !== 'string') throw bad();
  const typed = (text ?? '').trim().slice(0, 64);
  const digits = typed.replace(/[\s.-]/g, '');
  const hash = /^\d{11}$/.test(digits) ? await cpfHash(digits) : null;
  const values = [
    device ? [device] : devices, null, since, state || null, hash, hash ? '' : typed.replace(/[\\%_]/g, '\\$&'),
  ];
  const where = `($3::timestamptz IS NULL OR COALESCE(u.last_seen_at, u.created_at) >= $3)
    AND ($5::text IS NULL OR EXISTS (SELECT 1 FROM guest_registrations r WHERE r.id = u.registration_id AND r.cpf_hash = $5))
    AND ($6 = '' OR u.username ILIKE $6 || '%' OR EXISTS (SELECT 1 FROM guest_connections c WHERE c.access_id = ANY(u.ids) AND c.mac ILIKE $6 || '%'))`;
  const only = '($4::text IS NULL OR u.state = $4)';
  const totals = await queryOne<UsageTotals>(
    `${ROWS} SELECT COUNT(*) FILTER (WHERE ${only})::int AS accesses, COUNT(*) FILTER (WHERE ${only} AND u.state = 'online')::int AS online,
        COALESCE(SUM(u.online_seconds) FILTER (WHERE ${only}), 0) AS online_seconds,
        COALESCE(SUM(u.downloaded) FILTER (WHERE ${only}), 0) AS downloaded, COALESCE(SUM(u.uploaded) FILTER (WHERE ${only}), 0) AS uploaded,
        json_build_object(${USAGE_STATES.map((s) => `'${s}', COUNT(*) FILTER (WHERE u.state = '${s}')`).join(', ')}) AS states
      FROM accesses u WHERE ${where}`, values);
  const { page, limit, offset } = pageAt(body, totals!.accesses);
  const rows = await query<Row>(`${ROWS} SELECT ${COLUMNS} WHERE ${where} AND ${only} ORDER BY u.id DESC LIMIT ${limit} OFFSET ${offset}`, values);
  return { rows: rows.map(named), page, totals: totals!, byCpf: hash !== null };
}
