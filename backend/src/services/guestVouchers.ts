/**
 * Vouchers that end on the clock.
 *
 * RouterOS only counts a hotspot user's time online (limit-uptime): a 24-hour
 * voucher used an hour a day lasts 24 days. These end 24 hours after the first
 * login, or at a date set when they were made (an event), whether the guest is
 * online or not. The manager keeps the deadline and, every minute, disables
 * what has passed it. limit-uptime is still set, so a router the manager can't
 * reach never gives more online time than was sold.
 */
import { query } from '../config/database';
import { DeviceCollector, type DeviceRow } from './mikrotik/DeviceCollector';
import { tryDeviceLock } from './changeGuard/deviceLock';
import { rosDurationSeconds } from '../utils/rosDuration';
import { logSafe } from '../utils/logSafe';

/** 'usage' is RouterOS's own: time online, nothing kept here. */
export type VoucherMode = 'usage' | 'first_login' | 'until';

export interface VoucherRow {
  name: string; mode: VoucherMode; valid_seconds: number | null;
  /** Set when only the time online counts: how much of it. The router stops it there; the deadline is how long there is to use it. */
  online_seconds: number | null;
  first_used_at: Date | null; expires_at: Date | null; expired_at: Date | null;
}

export async function saveVouchers(deviceId: number, names: string[], mode: VoucherMode, seconds: number | null, until: Date | null, online: number | null = null): Promise<void> {
  if (mode === 'usage' || names.length === 0) return;
  await query(
    `INSERT INTO hotspot_vouchers (device_id, name, mode, valid_seconds, expires_at, online_seconds)
     SELECT $1, n, $3, $4, $5, $6 FROM unnest($2::text[]) n
     ON CONFLICT (device_id, name) DO UPDATE SET mode = EXCLUDED.mode, valid_seconds = EXCLUDED.valid_seconds, online_seconds = EXCLUDED.online_seconds,
       expires_at = EXCLUDED.expires_at, first_used_at = NULL, expired_at = NULL, created_at = NOW()`,
    [deviceId, names, mode, seconds, until, online]);
}

export const vouchersOf = (deviceId: number): Promise<VoucherRow[]> => query<VoucherRow>(
  `SELECT name, mode, valid_seconds, online_seconds, first_used_at, expires_at, expired_at FROM hotspot_vouchers WHERE device_id = $1`, [deviceId]);

/** On the history of who used this login: it is worth nothing from now on, if it still was. */
export const endAccesses = (deviceId: number, name: string): Promise<unknown> => query(
  `UPDATE guest_accesses SET ends_at = LEAST(ends_at, NOW()) WHERE username = $2 AND registration_id IN (
     SELECT r.id FROM guest_registrations r JOIN guest_portals p ON p.id = r.portal_id WHERE p.device_id = $1)`, [deviceId, name]);

export async function forgetVoucher(deviceId: number, name: string): Promise<void> {
  await query(`DELETE FROM hotspot_vouchers WHERE device_id = $1 AND name = $2`, [deviceId, name]);
  await endAccesses(deviceId, name);
}

type Pending = VoucherRow & { id: number; created_at: Date };

const PENDING = `v.expired_at IS NULL AND (v.expires_at IS NULL OR v.expires_at <= NOW())`;

async function checkDevice(device: DeviceRow): Promise<void> {
  // Someone is changing this router, or a change may still be undone: next minute.
  const release = await tryDeviceLock(device.id);
  if (!release) return;
  const collector = new DeviceCollector(device);
  try {
    const rows = await query<Pending>(`SELECT v.* FROM hotspot_vouchers v WHERE v.device_id = $1 AND ${PENDING}`, [device.id]);
    if (rows.length === 0) return;
    await collector.connect();
    const now = Date.now();
    const { users, active } = await collector.getHotspotUsage();
    const byName = new Map(users.map((u) => [u['name'], u]));
    for (const v of rows) {
      const user = byName.get(v.name);
      if (!user) { await forgetVoucher(device.id, v.name); continue; }
      const sessions = active.filter((a) => a['user'] === v.name);
      let expires = v.expires_at;
      if (!expires) {
        const used = rosDurationSeconds(user['uptime']) ?? 0;
        if (used === 0 && sessions.length === 0) continue; // not used yet
        const online = Math.max(0, ...sessions.map((s) => rosDurationSeconds(s['uptime']) ?? 0));
        const first = new Date(Math.max(now - (used + online) * 1000, v.created_at.getTime()));
        expires = new Date(first.getTime() + (v.valid_seconds ?? 0) * 1000);
        await query(`UPDATE hotspot_vouchers SET first_used_at = $2, expires_at = $3 WHERE id = $1`, [v.id, first, expires]);
      }
      if (expires.getTime() > now) continue;
      await collector.endHotspotUser(user['.id'], v.name, sessions.map((s) => s['.id']));
      await query(`UPDATE hotspot_vouchers SET expired_at = NOW() WHERE id = $1`, [v.id]);
    }
  } finally {
    collector.disconnect();
    release();
  }
}

let running = false;

export async function checkVouchers(): Promise<void> {
  if (running) return;
  running = true;
  try {
    const devices = await query<DeviceRow>(
      `SELECT d.* FROM devices d WHERE d.status = 'online'
          AND EXISTS (SELECT 1 FROM hotspot_vouchers v WHERE v.device_id = d.id AND ${PENDING})`);
    // A few at a time, so one slow router doesn't hold up the others' deadlines.
    while (devices.length > 0) {
      await Promise.all(devices.splice(0, 5).map((d) => checkDevice(d).catch((e) =>
        console.warn(`[vouchers] ${logSafe(d.name)}: ${logSafe((e as Error).message)}`))));
    }
  } finally {
    running = false;
  }
}
