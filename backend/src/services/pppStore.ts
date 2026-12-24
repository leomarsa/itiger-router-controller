/** Keeps what the polls read from PPP concentrators (utils/ppp.ts): users, sessions and history. */
import { query } from '../config/database';
import { fit } from '../utils/fit';
import { planSessions, sampleFrom, countersFrom, type OpenSession, type PppServerRow, type PppUserRow } from '../utils/ppp';

type Ros = Record<string, string>;

/** Registered users and servers, from the slow poll. A user removed from the router goes, its history stays. */
export async function storePppUsers(deviceId: number, servers: PppServerRow[], users: PppUserRow[]): Promise<void> {
  const rows = JSON.stringify(users.map((u) => ({
    ...u, name: fit(u.name, 128), service: fit(u.service, 16), profile: fit(u.profile, 128), remote_address: fit(u.remote_address, 128),
    last_caller_id: fit(u.last_caller_id, 128), last_logged_out: fit(u.last_logged_out, 32),
    last_disconnect_reason: fit(u.last_disconnect_reason, 128), bound_interface: fit(u.bound_interface, 128),
  })));
  await query(
    `INSERT INTO ppp_concentrators (device_id, servers, users_read_at) VALUES ($1, $2::jsonb, NOW())
     ON CONFLICT (device_id) DO UPDATE SET servers = EXCLUDED.servers, users_read_at = NOW()`,
    [deviceId, JSON.stringify(servers)]);
  await query(
    `INSERT INTO ppp_users (device_id, name, service, profile, remote_address, comment, disabled, last_caller_id,
                            last_logged_out, last_disconnect_reason, bound_interface, registered)
     SELECT DISTINCT ON (x.name) $1::int, x.name, x.service, x.profile, x.remote_address, x.comment, x.disabled, x.last_caller_id,
            x.last_logged_out, x.last_disconnect_reason, x.bound_interface, TRUE
       FROM jsonb_to_recordset($2::jsonb) AS x(name text, service text, profile text, remote_address text, comment text, disabled boolean,
            last_caller_id text, last_logged_out text, last_disconnect_reason text, bound_interface text)
     ON CONFLICT (device_id, name) DO UPDATE SET
       service = EXCLUDED.service, profile = EXCLUDED.profile, remote_address = EXCLUDED.remote_address, comment = EXCLUDED.comment,
       disabled = EXCLUDED.disabled, last_caller_id = EXCLUDED.last_caller_id, last_logged_out = EXCLUDED.last_logged_out,
       last_disconnect_reason = EXCLUDED.last_disconnect_reason, bound_interface = EXCLUDED.bound_interface, registered = TRUE`,
    [deviceId, rows]);
  // Gone from the router.
  await query(
    `DELETE FROM ppp_users u WHERE u.device_id = $1 AND u.registered
        AND NOT EXISTS (SELECT 1 FROM jsonb_to_recordset($2::jsonb) AS x(name text) WHERE x.name = u.name)`, [deviceId, rows]);
  await addUnregistered(deviceId);
}

/** Someone connected whom the router's own list doesn't have (RADIUS, or just removed) is a user too. */
async function addUnregistered(deviceId: number): Promise<void> {
  await query(
    `INSERT INTO ppp_users (device_id, name, service, registered, seen_online)
     SELECT DISTINCT ON (name) device_id, name, service, FALSE, TRUE FROM ppp_sessions
      WHERE device_id = $1 AND ended_at IS NULL AND name <> ''
     ON CONFLICT (device_id, name) DO NOTHING`, [deviceId]);
}

/** The router no longer serves PPP: it leaves the list, with what was read of it. The sessions' history stays until it expires. */
export async function forgetConcentrator(deviceId: number): Promise<void> {
  await query(`UPDATE ppp_sessions SET ended_at = last_seen_at WHERE device_id = $1 AND ended_at IS NULL`, [deviceId]);
  await query(`DELETE FROM ppp_users WHERE device_id = $1`, [deviceId]);
  await query(`DELETE FROM ppp_concentrators WHERE device_id = $1`, [deviceId]);
}

/** Who is connected now, from the fast poll. */
export async function storePppSessions(deviceId: number, active: Ros[], interfaces: Ros[], now = new Date()): Promise<void> {
  const [open, bound] = await Promise.all([
    query<OpenSession>(
      `SELECT id::int AS id, session_key, interface, started_at, last_seen_at, last_rx::float8 AS last_rx, last_tx::float8 AS last_tx,
              upload_bytes::float8 AS upload_bytes, download_bytes::float8 AS download_bytes
         FROM ppp_sessions WHERE device_id = $1 AND ended_at IS NULL`, [deviceId]),
    query<{ name: string; bound_interface: string }>(
      `SELECT name, bound_interface FROM ppp_users WHERE device_id = $1 AND bound_interface IS NOT NULL`, [deviceId]),
  ]);
  const plan = planSessions({
    active, open, counters: countersFrom(interfaces), bound: new Map(bound.map((b) => [b.name, b.bound_interface])), now,
  });

  if (plan.ended.length) {
    await query(
      `UPDATE ppp_sessions s SET ended_at = x.at, upload_bps = NULL, download_bps = NULL
         FROM jsonb_to_recordset($1::jsonb) AS x(id bigint, at timestamptz) WHERE s.id = x.id`, [JSON.stringify(plan.ended)]);
  }
  if (plan.kept.length) {
    await query(
      `UPDATE ppp_sessions s SET last_seen_at = $2, address = x.address, interface = x.interface, last_rx = x.last_rx, last_tx = x.last_tx,
              upload_bytes = x.upload_bytes, download_bytes = x.download_bytes, upload_bps = x.upload_bps, download_bps = x.download_bps
         FROM jsonb_to_recordset($1::jsonb) AS x(id bigint, address text, interface text, last_rx bigint, last_tx bigint,
              upload_bytes bigint, download_bytes bigint, upload_bps bigint, download_bps bigint)
        WHERE s.id = x.id`, [JSON.stringify(plan.kept.map((k) => ({ ...k, address: fit(k.address, 64), interface: fit(k.interface, 160) }))), now]);
  }
  if (plan.opened.length) {
    await query(
      `INSERT INTO ppp_sessions (device_id, session_key, name, service, caller_id, address, interface, radius, started_at, last_seen_at,
                                 last_rx, last_tx, upload_bytes, download_bytes)
       SELECT $1::int, x.session_key, x.name, x.service, x.caller_id, x.address, x.interface, x.radius, x.started_at, $3,
              x.last_rx, x.last_tx, x.upload_bytes, x.download_bytes
         FROM jsonb_to_recordset($2::jsonb) AS x(session_key text, name text, service text, caller_id text, address text, interface text,
              radius boolean, started_at timestamptz, last_rx bigint, last_tx bigint, upload_bytes bigint, download_bytes bigint)`,
      [deviceId, JSON.stringify(plan.opened.map((o) => ({
        ...o, name: fit(o.name, 128), service: fit(o.service, 16), caller_id: fit(o.caller_id, 128),
        address: fit(o.address, 64), interface: fit(o.interface, 160),
      }))), now]);
    await addUnregistered(deviceId);
  }
  if (plan.ended.length || plan.opened.length) {
    await query(
      `UPDATE ppp_users u SET offline_since = CASE WHEN s.open THEN NULL ELSE s.ended_at END, seen_online = TRUE
         FROM (SELECT name, bool_or(ended_at IS NULL) AS open, MAX(ended_at) AS ended_at FROM ppp_sessions
                WHERE device_id = $1 AND name = ANY(
                  SELECT name FROM ppp_sessions WHERE device_id = $1 AND (ended_at IS NULL OR id = ANY($2::bigint[])))
                GROUP BY name) s
        WHERE u.device_id = $1 AND u.name = s.name
          AND (u.offline_since IS DISTINCT FROM CASE WHEN s.open THEN NULL ELSE s.ended_at END OR NOT u.seen_online)`,
      [deviceId, plan.ended.map((e) => e.id)]);
  }

  const t = sampleFrom(plan);
  // One point a minute, the latest in it, whatever the poll interval is.
  await query(
    `INSERT INTO ppp_samples (device_id, at, online, pppoe, l2tp, upload_bps, download_bps)
     VALUES ($1, date_trunc('minute', $2::timestamptz), $3, $4, $5, $6, $7)
     ON CONFLICT (device_id, at) DO UPDATE SET online = EXCLUDED.online, pppoe = EXCLUDED.pppoe, l2tp = EXCLUDED.l2tp,
       upload_bps = COALESCE(EXCLUDED.upload_bps, ppp_samples.upload_bps), download_bps = COALESCE(EXCLUDED.download_bps, ppp_samples.download_bps)`,
    [deviceId, now, t.online, t.pppoe, t.l2tp, t.upload_bps, t.download_bps]);
  await query(
    `INSERT INTO ppp_concentrators (device_id, sessions_read_at) VALUES ($1, $2)
     ON CONFLICT (device_id) DO UPDATE SET sessions_read_at = EXCLUDED.sessions_read_at`, [deviceId, now]);
}
