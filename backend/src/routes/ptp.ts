import { Router, type Request, type Response, type NextFunction } from 'express';
import { query, queryOne } from '../config/database';
import { requireAuth, requireWrite } from '../middleware/auth';
import { activeSite } from '../middleware/site';
import { deviceHealthNow } from '../services/deviceHealthNow';
import { siteScopeDevices } from '../utils/siteScope';
import { guardIdParams, resourceSiteAccess } from '../utils/siteAccess';
import type { EndReading, Side, UsualBySide } from '../utils/ptp';

/**
 * Point-to-point radio links. Everything here comes from what the polls
 * stored; no request reaches a radio, and nothing is changed on one.
 *
 * A link can join two sites. An account that reaches only one of them sees the
 * link and its own end; the other end is only "in another site".
 */
const router = Router();
router.use(requireAuth);
guardIdParams(router, ['id'], 'Link not found');

/** A window for the charts, and how wide each point is, in seconds. */
const RANGES = new Map([
  ['1h', { hours: 1, step: 60 }], ['6h', { hours: 6, step: 120 }], ['24h', { hours: 24, step: 600 }],
  ['7d', { hours: 168, step: 3600 }], ['30d', { hours: 720, step: 14_400 }],
]);

interface Row {
  id: number; nickname: string | null; ssid: string | null; up: boolean; changed_at: string | null; first_seen_at: string; watched: boolean; usual: UsualBySide | null;
  outages_24h: number;
  ap_mac: string | null; ap_device_id: number | null; ap_name: string | null; ap_status: string | null; ap_site: number | null; ap_radio: string | null;
  ap_reading: EndReading | null; ap_model: string | null; ap_type: string | null; ap_ssh_only: boolean | null;
  station_mac: string; station_device_id: number | null; station_name: string | null; station_status: string | null; station_site: number | null;
  station_radio: string | null; station_reading: EndReading | null; station_model: string | null; station_type: string | null; station_ssh_only: boolean | null;
}
const SELECT = `
  SELECT l.id, l.nickname, l.ssid, l.up, l.changed_at, l.first_seen_at, l.watched, l.usual,
         (SELECT COUNT(*)::int FROM ptp_outages o WHERE o.link_id = l.id AND o.started_at > NOW() - INTERVAL '24 hours') AS outages_24h,
         l.ap_mac, l.ap_device_id, a.name AS ap_name, a.status AS ap_status, a.site_id AS ap_site, l.ap_radio, l.ap_reading, a.model AS ap_model,
         a.device_type AS ap_type, a.ssh_only AS ap_ssh_only,
         l.station_mac, l.station_device_id, s.name AS station_name, s.status AS station_status, s.site_id AS station_site, l.station_radio,
         l.station_reading, s.model AS station_model, s.device_type AS station_type, s.ssh_only AS station_ssh_only
    FROM ptp_links l LEFT JOIN devices a ON a.id = l.ap_device_id LEFT JOIN devices s ON s.id = l.station_device_id`;

/** Whether the account reaches a site: a fleet-wide one reaches them all. */
const reaches = (req: Request, site: number | null) => !req.user?.siteRoles || (site !== null && req.user.siteRoles[site] !== undefined);

function endOf(req: Request, r: Row, side: Side) {
  const e = side === 'ap'
    ? { mac: r.ap_mac, id: r.ap_device_id, name: r.ap_name, status: r.ap_status, site: r.ap_site, radio: r.ap_radio, reading: r.ap_reading, model: r.ap_model, type: r.ap_type, ssh: r.ap_ssh_only }
    : { mac: r.station_mac, id: r.station_device_id, name: r.station_name, status: r.station_status, site: r.station_site, radio: r.station_radio, reading: r.station_reading, model: r.station_model, type: r.station_type, ssh: r.station_ssh_only };
  if (e.id !== null && !reaches(req, e.site)) {
    return { mac: e.mac, device_id: null, name: null, status: null, model: null, radio: null, reading: null, usual: null, other_site: true, can_align: false };
  }
  return {
    mac: e.mac, device_id: e.id, name: e.name, status: e.status, model: e.model, radio: e.radio, reading: e.id === null ? null : e.reading,
    usual: e.id === null ? null : r.usual?.[side] ?? null, other_site: false, can_align: e.type === 'wisp' && !e.ssh,
  };
}

const present = (req: Request, r: Row) => {
  const [ap, station] = [endOf(req, r, 'ap'), endOf(req, r, 'station')];
  return {
    // A name for the whole link may name the end this account can't see.
    id: r.id, nickname: ap.other_site || station.other_site ? null : r.nickname,
    ssid: r.ssid, up: r.up, changed_at: r.changed_at, first_seen_at: r.first_seen_at, watched: r.watched, outages_24h: r.outages_24h,
    ap, station,
  };
};

// GET /api/ptp — the links with an end in view, and the radios that could not be read.
router.get('/', async (req, res) => {
  const scope = activeSite(req);
  const [a, s, d] = ['a', 's', 'd'].map((t) => siteScopeDevices(scope, t));
  const [links, problems] = await Promise.all([
    query<Row>(`${SELECT} WHERE (a.id IS NOT NULL OR s.id IS NOT NULL) ${a ? `AND (${a} OR ${s})` : ''} ORDER BY l.up, a.name, s.name, l.id`),
    query(`SELECT d.id AS device_id, d.name AS device_name, d.ptp_problem AS problem FROM devices d
            WHERE d.ptp_problem IS NOT NULL AND d.status = 'online' ${d ? `AND ${d}` : ''} ORDER BY d.name`),
  ]);
  res.json({ links: links.map((r) => present(req, r)), problems });
});

/** The link, when the account reaches either end; "not found" otherwise. */
async function visibleLink(req: Request, res: Response, next: NextFunction): Promise<void> {
  const row = await queryOne<Row>(`${SELECT} WHERE l.id = $1`, [Number(req.params.id)]);
  if (!row || !((row.ap_device_id !== null && reaches(req, row.ap_site)) || (row.station_device_id !== null && reaches(req, row.station_site)))) {
    res.status(404).json({ error: 'Link not found' });
    return;
  }
  res.locals.ends = { ap: endOf(req, row, 'ap').device_id, station: endOf(req, row, 'station').device_id };
  res.locals.sides = (['ap', 'station'] as const).filter((side) => res.locals.ends[side] !== null);
  next();
}

// GET /api/ptp/:id/history?range= — signal and rate of each end over time.
router.get('/:id/history', visibleLink, async (req, res) => {
  const range = RANGES.get(String(req.query.range ?? '24h'));
  if (!range) return res.status(400).json({ error: `range must be one of ${[...RANGES.keys()].join(', ')}` });
  return res.json(await query(
    `SELECT to_timestamp(FLOOR(EXTRACT(EPOCH FROM at) / $3) * $3) AS time, side, ROUND(AVG(signal_dbm), 1)::float8 AS signal,
            MIN(signal_dbm)::float8 AS lowest_signal, ROUND(AVG(tx_ccq))::float8 AS ccq, ROUND(AVG(tx_rate_mbps), 1)::float8 AS tx_rate
       FROM ptp_samples WHERE link_id = $1 AND at > NOW() - make_interval(hours => $2) AND side = ANY($4::text[])
      GROUP BY 1, 2 ORDER BY 1, 2`, [Number(req.params.id), range.hours, range.step, res.locals.sides]));
});

// GET /api/ptp/:id/health — CPU, memory, uptime, temperature and voltage of the radio at each end in reach.
router.get('/:id/health', visibleLink, async (_req, res) => {
  const of = (id: number | null) => (id === null ? null : deviceHealthNow(id));
  try {
    const [ap, station] = await Promise.all([of(res.locals.ends.ap), of(res.locals.ends.station)]);
    return res.json({ ap, station });
  } catch {
    return res.status(503).json({ error: 'The metrics database could not be read, so this data is unavailable right now.' });
  }
});

// GET /api/ptp/:id/outages — when it was down, newest first.
router.get('/:id/outages', visibleLink, async (req, res) => {
  res.json(await query(`SELECT id::int AS id, started_at, ended_at FROM ptp_outages WHERE link_id = $1 ORDER BY started_at DESC LIMIT 50`, [Number(req.params.id)]));
});

/** Changes to a link need every managed end of it in reach. */
const bothEnds = resourceSiteAccess(async (req) => {
  const row = await queryOne<{ ids: number[] }>(
    `SELECT ARRAY_REMOVE(ARRAY[ap_device_id, station_device_id], NULL) AS ids FROM ptp_links WHERE id = $1`, [Number(req.params.id)]);
  return row?.ids ?? [];
}, 'Link not found');

// PUT /api/ptp/:id/watch { watched } — alert about this link. Kept in the panel; the radios aren't touched.
router.put('/:id/watch', bothEnds, requireWrite, async (req, res) => {
  const watched = req.body?.watched;
  if (typeof watched !== 'boolean') return res.status(400).json({ error: 'watched must be true or false' });
  const row = await queryOne(
    `UPDATE ptp_links SET watched = $2, down_alerted_at = NULL, alerted = NULL WHERE id = $1 RETURNING id, watched`, [Number(req.params.id), watched]);
  return row ? res.json(row) : res.status(404).json({ error: 'Link not found' });
});

/** Same as the column. */
const NICKNAME_MAX = 80;

// PUT /api/ptp/:id/nickname { nickname } — name the link; empty goes back to the radios' names. Kept in the panel only.
router.put('/:id/nickname', bothEnds, requireWrite, async (req, res) => {
  const { nickname } = (req.body ?? {}) as { nickname?: unknown };
  const name = typeof nickname === 'string' ? nickname.replace(/\s+/g, ' ').trim() : nickname;
  if (name !== null && (typeof name !== 'string' || name.length > NICKNAME_MAX)) {
    return res.status(400).json({ error: `The nickname must have at most ${NICKNAME_MAX} characters` });
  }
  const row = await queryOne(`UPDATE ptp_links SET nickname = $2 WHERE id = $1 RETURNING id, nickname`, [Number(req.params.id), name || null]);
  return row ? res.json(row) : res.status(404).json({ error: 'Link not found' });
});

// DELETE /api/ptp/:id — forget a link that no longer exists, with its history. One still connected comes back.
router.delete('/:id', bothEnds, requireWrite, async (req, res) => {
  const row = await queryOne(`DELETE FROM ptp_links WHERE id = $1 RETURNING id`, [Number(req.params.id)]);
  return row ? res.status(204).end() : res.status(404).json({ error: 'Link not found' });
});

export default router;
