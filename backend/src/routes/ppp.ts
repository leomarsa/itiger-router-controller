import { Router } from 'express';
import { query, queryOne } from '../config/database';
import { requireAuth, requireWrite } from '../middleware/auth';
import { activeSite } from '../middleware/site';
import { deviceVitals } from '../services/latestMetrics';
import { DEFAULT_TEMP_LIMIT_C } from '../utils/deviceHealth';
import { siteScopeByDevice } from '../utils/siteScope';
import { deviceIdParam, deviceSiteAccess, guardIdParams } from '../utils/siteAccess';

/**
 * PPP concentrators: routers whose clients log in over PPPoE, L2TP and the
 * other PPP services. Everything here comes from what the polls stored; no
 * request reaches a router, and nothing is changed on one.
 */
const router = Router();
router.use(requireAuth);
router.use(deviceSiteAccess(deviceIdParam));
guardIdParams(router, ['id'], 'Device not found');

/** A window for the charts, and how wide each point is. */
const RANGES = new Map([
  ['1h', { hours: 1, step: 60 }], ['6h', { hours: 6, step: 120 }], ['24h', { hours: 24, step: 600 }],
  ['7d', { hours: 168, step: 3600 }], ['30d', { hours: 720, step: 14_400 }],
]);

const SUMMARY = `
  SELECT c.device_id, d.name AS device_name, d.ip_address, d.status AS device_status, c.servers, c.sessions_read_at, c.users_read_at,
         u.registered, u.disabled, u.offline, u.watched_down, s.online, s.upload_bps, s.download_bps,
         (SELECT COUNT(*)::int FROM ppp_sessions e WHERE e.device_id = c.device_id AND e.ended_at > NOW() - INTERVAL '24 hours') AS drops_24h,
         (SELECT MAX(p.online)::int FROM ppp_samples p WHERE p.device_id = c.device_id AND p.at > NOW() - INTERVAL '24 hours') AS peak_24h
    FROM ppp_concentrators c JOIN devices d ON d.id = c.device_id
    LEFT JOIN LATERAL (
      SELECT COUNT(*) FILTER (WHERE registered)::int AS registered, COUNT(*) FILTER (WHERE disabled)::int AS disabled,
             COUNT(*) FILTER (WHERE x.registered AND NOT x.disabled AND NOT x.is_open)::int AS offline,
             COUNT(*) FILTER (WHERE x.watched AND NOT x.disabled AND NOT x.is_open)::int AS watched_down
        FROM (SELECT p.registered, p.disabled, p.watched,
                     EXISTS (SELECT 1 FROM ppp_sessions o WHERE o.device_id = p.device_id AND o.name = p.name AND o.ended_at IS NULL) AS is_open
                FROM ppp_users p WHERE p.device_id = c.device_id) x) u ON TRUE
    LEFT JOIN LATERAL (
      SELECT COUNT(*)::int AS online, SUM(upload_bps)::float8 AS upload_bps, SUM(download_bps)::float8 AS download_bps
        FROM ppp_sessions WHERE device_id = c.device_id AND ended_at IS NULL) s ON TRUE`;

// GET /api/ppp — the concentrators in view, with their counts.
router.get('/', async (req, res) => {
  const scope = siteScopeByDevice(activeSite(req), 'c.device_id');
  res.json(await query(`${SUMMARY} WHERE d.status <> 'disabled' ${scope ? `AND ${scope}` : ''} ORDER BY s.online DESC, d.name`));
});

// GET /api/ppp/:id/health — the router's own CPU, memory, uptime and temperature.
router.get('/:id/health', async (req, res) => {
  const id = Number(req.params.id);
  const device = await queryOne<{ checked_recently: boolean }>(
    `SELECT ros_version, firmware_version, status, boot_at,
            COALESCE(health_checked_at > NOW() - INTERVAL '1 hour', FALSE) AS checked_recently,
            (SELECT value FROM app_settings WHERE key = 'health_temp_limit_c') AS temperature_limit
       FROM devices WHERE id = $1`, [id]) as (Record<string, unknown> & { checked_recently: boolean }) | null;
  if (!device) return res.status(404).json({ error: 'Device not found' });
  let vitals;
  try {
    vitals = await deviceVitals(id);
  } catch {
    return res.status(503).json({ error: 'The metrics database could not be read, so this data is unavailable right now.' });
  }
  const { checked_recently: checked, ...rest } = device;
  return res.json({
    ...rest, ...vitals,
    temperature_limit: Number(device.temperature_limit) || DEFAULT_TEMP_LIMIT_C,
    // The health was read and had no temperature in it: this model has no sensor.
    has_sensor: vitals.temperatures.length > 0 ? true : checked ? false : null,
  });
});

// GET /api/ppp/:id/users — every user, each with its session when connected (one row per session).
router.get('/:id/users', async (req, res) => {
  const id = Number(req.params.id);
  res.json(await query(
    `SELECT u.name, u.service AS user_service, u.profile, u.remote_address, u.comment, u.disabled, u.registered, u.watched,
            u.offline_since, u.last_caller_id, u.last_logged_out, u.last_disconnect_reason,
            s.id::int AS session_id, s.service, s.caller_id, s.address, s.interface, s.radius, s.started_at,
            s.upload_bytes::float8 AS upload_bytes, s.download_bytes::float8 AS download_bytes,
            s.upload_bps::float8 AS upload_bps, s.download_bps::float8 AS download_bps
       FROM ppp_users u LEFT JOIN ppp_sessions s ON s.device_id = u.device_id AND s.name = u.name AND s.ended_at IS NULL
      WHERE u.device_id = $1 ORDER BY u.name, s.started_at`, [id]));
});

// GET /api/ppp/:id/history?range= — clients online and traffic over time. A
// point's clients are the most there were in it; its traffic is the average.
router.get('/:id/history', async (req, res) => {
  const range = RANGES.get(String(req.query.range ?? '24h'));
  if (!range) return res.status(400).json({ error: `range must be one of ${[...RANGES.keys()].join(', ')}` });
  return res.json(await query(
    `SELECT to_timestamp(FLOOR(EXTRACT(EPOCH FROM at) / $3) * $3) AS time, MAX(online)::int AS online, MIN(online)::int AS lowest,
            AVG(upload_bps)::float8 AS upload_bps, AVG(download_bps)::float8 AS download_bps
       FROM ppp_samples WHERE device_id = $1 AND at > NOW() - make_interval(hours => $2)
      GROUP BY 1 ORDER BY 1`, [Number(req.params.id), range.hours, range.step]));
});

// GET /api/ppp/:id/sessions[?name=] — ended sessions, newest first: a client's, or everyone's.
router.get('/:id/sessions', async (req, res) => {
  const name = req.query.name;
  if (name !== undefined && typeof name !== 'string') return res.status(400).json({ error: 'name must be text' });
  return res.json(await query(
    `SELECT s.id::int AS id, s.name, u.comment, s.service, s.caller_id, s.address, s.started_at, s.ended_at,
            s.upload_bytes::float8 AS upload_bytes, s.download_bytes::float8 AS download_bytes
       FROM ppp_sessions s LEFT JOIN ppp_users u ON u.device_id = s.device_id AND u.name = s.name
      WHERE s.device_id = $1 AND s.ended_at IS NOT NULL ${name === undefined ? '' : 'AND s.name = $2'}
      ORDER BY s.ended_at DESC LIMIT 100`, name === undefined ? [Number(req.params.id)] : [Number(req.params.id), name]));
});

// PUT /api/ppp/:id/watch { name, watched } — alert when this client goes down.
// Kept in the panel; the router isn't touched.
router.put('/:id/watch', requireWrite, async (req, res) => {
  const { name, watched } = req.body ?? {};
  if (typeof name !== 'string' || !name) return res.status(400).json({ error: 'name is required' });
  if (typeof watched !== 'boolean') return res.status(400).json({ error: 'watched must be true or false' });
  const row = await queryOne(
    `UPDATE ppp_users SET watched = $3, down_alerted_at = NULL WHERE device_id = $1 AND name = $2 RETURNING name, watched`,
    [Number(req.params.id), name, watched]);
  if (!row) return res.status(404).json({ error: 'This client is no longer on the concentrator.' });
  return res.json(row);
});

export default router;
