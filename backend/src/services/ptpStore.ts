/** Keeps what the polls read from the radios of point-to-point links (utils/ptp.ts). */
import { pool, query } from '../config/database';
import { fit } from '../utils/fit';
import type { AlignmentSnapshot } from './mikrotik/antennaAlignment';
import { apMayClaim, linkState, readingFrom, sightings, type KnownRadio, type Sighting, type StoredLink } from '../utils/ptp';

/** One reading a minute is one point on the charts; the fast poll can be quicker. */
const READ_EVERY_MS = 55_000;
const lastRead = new Map<number, number>();

const LINK = `id, station_mac, ap_mac, ap_device_id, station_device_id, ap_radio, station_radio, ap_reading, station_reading, up`;

/**
 * Should this poll read the device's radios for links? Radios made for it
 * (Wireless Systems, 60 GHz), any in station mode, and the access points of
 * links already known.
 */
export async function ptpReadDue(deviceId: number, deviceType: string, now = Date.now()): Promise<boolean> {
  if (now - (lastRead.get(deviceId) ?? 0) < READ_EVERY_MS) return false;
  if (deviceType !== 'wisp') {
    const [row] = await query<{ yes: boolean }>(
      `SELECT EXISTS (SELECT 1 FROM wireless_interfaces WHERE device_id = $1 AND NOT disabled AND mode LIKE 'station%')
           OR EXISTS (SELECT 1 FROM interfaces WHERE device_id = $1 AND (type ILIKE '%w60g%' OR type ILIKE '%wave2%' OR name LIKE 'wlan60-%'))
           OR EXISTS (SELECT 1 FROM ptp_links WHERE ap_device_id = $1 OR station_device_id = $1) AS yes`, [deviceId]);
    if (!row?.yes) { lastRead.set(deviceId, now); return false; }
  }
  lastRead.set(deviceId, now);
  return true;
}

/** Managed radios by MAC. A radio's own row wins over a CAPsMAN controller's copy of it. */
async function knownRadios(macs: string[]): Promise<Map<string, KnownRadio>> {
  if (macs.length === 0) return new Map();
  const rows = await query<KnownRadio & { mac: string }>(
    `SELECT DISTINCT ON (mac) mac, device_id, radio, mode FROM (
       SELECT UPPER(w.mac_address) AS mac, w.device_id, w.name AS radio, w.mode,
              CASE WHEN EXISTS (SELECT 1 FROM capsman_radios c WHERE c.controller_device_id = w.device_id AND NOT c.local
                                  AND c.interface_name = w.name) THEN 2 ELSE 0 END AS rank
         FROM wireless_interfaces w WHERE UPPER(w.mac_address) = ANY($1::text[])
       UNION ALL
       SELECT UPPER(i.mac_address), i.device_id, i.name, NULL, 1 FROM interfaces i
        WHERE UPPER(i.mac_address) = ANY($1::text[]) AND (i.type ~* '(w60g|wlan|wifi)' OR i.name ~* '^(wlan|wifi)')
     ) x ORDER BY mac, rank, device_id`, [macs]);
  return new Map(rows.map((r) => [r.mac, r]));
}

export async function storePtp(device: { id: number; device_type: string }, snapshot: AlignmentSnapshot, now = new Date()): Promise<void> {
  const own = snapshot.radios.flatMap((r) => r.mac_address ?? []);
  const heard = snapshot.radios.flatMap((r) => r.peers.flatMap((p) => p.mac_address ?? []));
  const [known, links] = await Promise.all([
    knownRadios([...new Set([...own, ...heard])]),
    query<StoredLink>(
      `SELECT ${LINK} FROM ptp_links WHERE ap_mac = ANY($1::text[]) OR station_mac = ANY($1::text[]) OR station_mac = ANY($2::text[])`, [own, heard]),
  ]);
  const problem = snapshot.radios.find((r) => r.error && !r.disabled && r.peers.length === 0);
  await query(`UPDATE devices SET ptp_problem = $2 WHERE id = $1 AND ptp_problem IS DISTINCT FROM $2`,
    [device.id, problem ? fit(problem.name, 64) : null]);
  for (const s of sightings({ deviceId: device.id, deviceType: device.device_type, radios: snapshot.radios, links, known })) {
    await storeSighting(device.id, s, known, now);
  }
}

/** One link, locked while it changes: its two ends are polled at the same time. */
async function storeSighting(deviceId: number, s: Sighting, known: Map<string, KnownRadio>, now: Date): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const created = s.peer
      ? await client.query(`INSERT INTO ptp_links (station_mac, first_seen_at) VALUES ($1, $2) ON CONFLICT (station_mac) DO NOTHING RETURNING id`, [s.station_mac, now])
      : { rows: [] };
    const link = (await client.query(`SELECT ${LINK} FROM ptp_links WHERE station_mac = $1 FOR UPDATE`, [s.station_mac])).rows[0] as StoredLink | undefined;
    if (!link || (s.side === 'ap' && !apMayClaim(link, s.ap_mac!, now.getTime()))) { await client.query('ROLLBACK'); return; }

    const apMac = s.ap_mac ?? link.ap_mac;
    // Another access point: what the old one said isn't about this link any more.
    const moved = link.ap_mac !== null && apMac !== link.ap_mac;
    const far = s.side === 'station' ? (apMac ? known.get(apMac) : undefined) : known.get(s.station_mac);
    const other = far && far.device_id !== deviceId ? far : undefined;
    const reading = readingFrom(s, s.side === 'station' ? link.station_reading : moved ? null : link.ap_reading, now);
    const ap = s.side === 'ap'
      ? { device: deviceId, radio: s.radio, reading }
      : { device: other?.device_id ?? (moved ? null : link.ap_device_id), radio: other?.radio ?? (moved ? null : link.ap_radio), reading: moved ? null : link.ap_reading };
    const station = s.side === 'station'
      ? { device: deviceId, radio: s.radio, reading }
      : { device: other?.device_id ?? link.station_device_id, radio: other?.radio ?? link.station_radio, reading: link.station_reading };

    const change = linkState({ ap: ap.reading, station: station.reading }, s.side, link.up, now);
    await client.query(
      `UPDATE ptp_links SET ap_mac = $2, ap_device_id = $3, ap_radio = $4, ap_reading = $5, station_device_id = $6, station_radio = $7,
              station_reading = $8, ssid = COALESCE($9, ssid), up = COALESCE($10, up), changed_at = COALESCE($11, changed_at),
              usual = CASE WHEN $12 THEN NULL ELSE usual END
        WHERE id = $1`,
      [link.id, apMac, ap.device, fit(ap.radio, 64), JSON.stringify(ap.reading), station.device, fit(station.radio, 64), JSON.stringify(station.reading),
        fit(s.ssid || null, 100), change?.up ?? null, change?.since ?? null, moved]);
    if (change && !change.up) {
      await client.query(`INSERT INTO ptp_outages (link_id, started_at) VALUES ($1, $2)`, [link.id, change.since]);
    } else if (change?.up && created.rows.length === 0) {
      await client.query(`UPDATE ptp_outages SET ended_at = $2 WHERE link_id = $1 AND ended_at IS NULL`, [link.id, now]);
    }
    if (reading.connected) {
      await client.query(
        `INSERT INTO ptp_samples (link_id, side, at, signal_dbm, snr_db, tx_ccq, tx_rate_mbps, rx_rate_mbps, signal_quality)
         VALUES ($1, $2, date_trunc('minute', $3::timestamptz), $4, $5, $6, $7, $8, $9) ON CONFLICT DO NOTHING`,
        [link.id, s.side, now, reading.signal_dbm, reading.snr_db, reading.tx_ccq, reading.tx_rate_mbps, reading.rx_rate_mbps, reading.signal_quality]);
    }
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

/** At least six hours of readings, before a usual value means anything. */
const MIN_SAMPLES = 360;

/**
 * Once an hour: each link's usual signal and rate over the last week, leaving
 * out the last hour so a fault doesn't count as usual while it happens. Links
 * nobody has read for 90 days, or whose devices were removed, go.
 */
export async function refreshUsual(): Promise<void> {
  await query(
    `UPDATE ptp_links l SET usual = u.usual FROM (
       SELECT link_id, jsonb_object_agg(side, jsonb_build_object('signal', signal, 'rate', rate)) AS usual FROM (
         SELECT link_id, side, percentile_cont(0.5) WITHIN GROUP (ORDER BY signal_dbm) AS signal,
                percentile_cont(0.5) WITHIN GROUP (ORDER BY tx_rate_mbps) AS rate
           FROM ptp_samples WHERE at BETWEEN NOW() - INTERVAL '7 days' AND NOW() - INTERVAL '1 hour'
          GROUP BY link_id, side HAVING COUNT(*) >= ${MIN_SAMPLES}) s
        GROUP BY link_id) u
      WHERE u.link_id = l.id`);
  await query(
    `DELETE FROM ptp_links WHERE (ap_device_id IS NULL AND station_device_id IS NULL)
        OR GREATEST((ap_reading->>'at')::timestamptz, (station_reading->>'at')::timestamptz, first_seen_at) < NOW() - INTERVAL '90 days'`);
}

/**
 * The radios a scheduled scan may use. A scan takes a radio off its channel,
 * and on a link that cuts off everything behind it: links, stations and
 * devices made for links are left out, with the other networks of the same radio.
 */
export async function scannableRadios(deviceId: number): Promise<{ name: string }[]> {
  return query<{ name: string }>(
    `WITH radio AS (
       SELECT w.name, COALESCE(NULLIF(w.config_json->>'master-interface', ''), w.name) AS physical,
              COALESCE(w.mode, '') LIKE 'station%'
                OR EXISTS (SELECT 1 FROM ptp_links l WHERE (l.ap_device_id = w.device_id AND l.ap_radio = w.name)
                                                        OR (l.station_device_id = w.device_id AND l.station_radio = w.name)) AS linked
         FROM wireless_interfaces w JOIN devices d ON d.id = w.device_id
        WHERE w.device_id = $1 AND NOT w.disabled AND d.device_type <> 'wisp')
     SELECT name FROM radio r WHERE NOT EXISTS (SELECT 1 FROM radio x WHERE x.physical = r.physical AND x.linked) ORDER BY name`, [deviceId]);
}
