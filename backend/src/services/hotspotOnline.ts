/**
 * Who is on the hotspots, over every router at once.
 *
 * It is read from the routers when someone looks, never stored. A reading is
 * kept a few seconds, so several people with the page open cost each router one
 * connection, and a router with no hotspot is left alone for a while.
 */
import { query } from '../config/database';
import type { AuthPayload } from '../middleware/auth';
import { mapWithConcurrency, FLEET_ACTION_CONCURRENCY } from '../utils/concurrency';
import { logSafe } from '../utils/logSafe';
import { canSeeDeviceSecrets, SECRET_MASK } from '../utils/redactSecrets';
import { rosDurationSeconds } from '../utils/rosDuration';
import { roleInSite } from '../utils/siteAccess';
import { siteScopeDevices, type SiteScope } from '../utils/siteScope';
import { isVoucherCode } from '../utils/voucherCodes';
import { DeviceCollector, type DeviceRow, type HotspotReading } from './mikrotik/DeviceCollector';

const FRESH_MS = 10_000;
const NO_HOTSPOT_MS = 10 * 60_000;

interface Kept { at: number; reading: Promise<HotspotReading | null> }
const kept = new Map<number, Kept>();

/** After a change on the router: read it again the next time someone looks. */
export const forgetReading = (deviceId: number): void => { kept.delete(deviceId); };

async function read(device: DeviceRow): Promise<HotspotReading | null> {
  const collector = new DeviceCollector(device);
  try {
    await collector.connect();
    return await collector.readHotspot();
  } finally {
    collector.disconnect();
  }
}

/** The router's hotspot now, or a few seconds ago; null when it has none. */
async function readingOf(device: DeviceRow, everyRouter: boolean): Promise<HotspotReading | null> {
  const last = kept.get(device.id);
  if (last && Date.now() - last.at < NO_HOTSPOT_MS) {
    const reading = await last.reading;
    if (reading ? Date.now() - last.at < FRESH_MS : !everyRouter) return reading;
    // Someone else asked again while this one waited.
    const newer = kept.get(device.id);
    if (newer && newer !== last) return newer.reading;
  }
  const mine: Kept = { at: Date.now(), reading: read(device) };
  kept.set(device.id, mine);
  // A router that couldn't be read is tried again the next time.
  mine.reading.catch(() => { if (kept.get(device.id) === mine) kept.delete(device.id); });
  return mine.reading;
}

export interface OnlineRouter {
  id: number; name: string; site_id: number | null; site_name: string | null;
  state: 'online' | 'offline' | 'unreachable';
  servers: { name: string; interface: string; disabled: boolean }[];
  /** Guests the licence lets on at once; null when unlimited or unknown. */
  max_active: number | null;
  can_write: boolean; is_admin: boolean;
}

export interface OnlineGuest {
  device_id: number; id: string; user: string; kind: 'voucher' | 'free' | 'login';
  ip: string; mac: string; server: string;
  since: string; ends_at: string | null; downloaded: number; uploaded: number;
  /** The guest's registration, only for who may open it. */
  registration_id: number | null;
}

type Row = DeviceRow & { site_id: number | null; site_name: string | null; known: boolean };
interface Link { device_id: number; username: string; mac: string | null; registration_id: number }
interface Deadline { device_id: number; name: string; expires_at: Date }

/** A phone's own registration, or else the last one that used this login. */
function registrationOf(links: Link[], user: string, mac: string): number | null {
  const used = links.filter((l) => l.username === user);
  return (used.find((l) => l.mac === mac) ?? used[0])?.registration_id ?? null;
}

export async function hotspotsOnline(user: AuthPayload, scope: SiteScope, everyRouter = false): Promise<{ routers: OnlineRouter[]; guests: OnlineGuest[] }> {
  const inScope = siteScopeDevices(scope, 'd');
  const devices = await query<Row>(
    `SELECT d.*, s.name AS site_name,
            (EXISTS (SELECT 1 FROM guest_portals p WHERE p.device_id = d.id)
              OR EXISTS (SELECT 1 FROM hotspot_vouchers v WHERE v.device_id = d.id)) AS known
       FROM devices d LEFT JOIN sites s ON s.id = d.site_id
      WHERE d.device_type IN ('router', 'wireless_ap')${inScope ? ` AND ${inScope}` : ''} ORDER BY d.name, d.id`);

  const readings = await mapWithConcurrency(devices, FLEET_ACTION_CONCURRENCY, async (d) => {
    if (d.status !== 'online') return 'offline' as const;
    try {
      return await readingOf(d, everyRouter);
    } catch (e) {
      console.warn(`[hotspot] ${logSafe(d.name)}: ${logSafe((e as Error).message)}`);
      return 'unreachable' as const;
    }
  });

  const shown = devices.flatMap((device, i) => {
    const reading = readings[i];
    // A router that doesn't answer is listed only when it is known to have a hotspot.
    return reading === null || (typeof reading === 'string' && !device.known) ? [] : [{ device, reading }];
  });
  const ids = shown.map((s) => s.device.id);
  const names = [...new Set(shown.flatMap((s) => (typeof s.reading === 'string' ? [] : s.reading!.active.map((a) => a['user'] ?? ''))))];
  const [links, deadlines] = names.length === 0 ? [[], []] : await Promise.all([
    query<Link>(
      `SELECT p.device_id, a.username, a.mac, a.registration_id
         FROM guest_accesses a JOIN guest_registrations r ON r.id = a.registration_id JOIN guest_portals p ON p.id = r.portal_id
        WHERE p.device_id = ANY($1::int[]) AND a.username = ANY($2::text[]) ORDER BY a.id DESC`, [ids, names]),
    query<Deadline>(
      `SELECT device_id, name, expires_at FROM hotspot_vouchers
        WHERE device_id = ANY($1::int[]) AND name = ANY($2::text[]) AND expires_at IS NOT NULL`, [ids, names]),
  ]);

  const routers: OnlineRouter[] = [];
  const guests: OnlineGuest[] = [];
  for (const { device, reading } of shown) {
    const role = roleInSite(user, device.site_id) ?? undefined;
    const sees = canSeeDeviceSecrets({ role });
    const answered = typeof reading === 'string' || !reading ? null : reading;
    routers.push({
      id: device.id, name: device.name, site_id: device.site_id, site_name: device.site_name,
      state: typeof reading === 'string' ? reading : 'online',
      servers: (answered?.servers ?? []).map((s) => ({ name: s['name'] ?? '', interface: s['interface'] ?? '', disabled: s['disabled'] === 'true' })),
      max_active: answered?.maxActive ?? null, can_write: sees, is_admin: role === 'admin',
    });
    if (!answered) continue;
    const used = links.filter((l) => l.device_id === device.id);
    const ends = new Map(deadlines.filter((d) => d.device_id === device.id).map((d) => [d.name, d.expires_at.getTime()]));
    for (const a of answered.active) {
      const name = a['user'] ?? '';
      const kind = isVoucherCode(name) ? 'voucher' : /^g-[0-9a-f]{12}$/.test(name) ? 'free' : 'login';
      const left = rosDurationSeconds(a['session-time-left']);
      const end = Math.min(ends.get(name) ?? Infinity, left ? answered.at + left * 1000 : Infinity);
      guests.push({
        device_id: device.id, id: a['.id'] ?? '',
        // A voucher's code is its password too.
        user: sees || kind === 'login' ? name : SECRET_MASK,
        kind, ip: a['address'] ?? '', mac: a['mac-address'] ?? '', server: a['server'] ?? '',
        since: new Date(answered.at - (rosDurationSeconds(a['uptime']) ?? 0) * 1000).toISOString(),
        ends_at: Number.isFinite(end) ? new Date(end).toISOString() : null,
        downloaded: Number(a['bytes-out'] ?? 0), uploaded: Number(a['bytes-in'] ?? 0),
        registration_id: role === 'admin' ? registrationOf(used, name, a['mac-address'] ?? '') : null,
      });
    }
  }
  return { routers, guests };
}

/**
 * Take a guest off a router. They can log in again with the same code, unless
 * `block`: then the login itself ends. False when that phone had already left:
 * RouterOS uses its row numbers again, so the phone is checked, not just the row.
 */
export async function takeOffline(deviceId: number, collector: DeviceCollector, id: string, mac: string, block: boolean): Promise<boolean> {
  const name = await collector.endHotspotSession(id, mac, block);
  if (name === null) return false;
  if (block) await query(`UPDATE hotspot_vouchers SET expired_at = NOW() WHERE device_id = $1 AND name = $2`, [deviceId, name]);
  return true;
}
