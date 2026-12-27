import { randomBytes } from 'crypto';
import { query, queryOne } from '../../config/database';
import { DeviceCollector, type DeviceRow } from '../mikrotik/DeviceCollector';
import { tryDeviceLock } from '../changeGuard/deviceLock';
import { forgetVoucher, saveVouchers } from '../guestVouchers';
import { rosDurationSeconds } from '../../utils/rosDuration';
import { logSafe } from '../../utils/logSafe';
import { PortalError } from './config';
import type { Portal, PortalRouter } from './store';

/**
 * Getting a registered guest online, and the record of when they were.
 *
 * A voucher is only noted here: the router itself says whether it is good, so
 * this server can't be used to try codes. For free access the manager creates
 * the login on the router first.
 */
const FREE_COMMENT = 'cadastro grátis';

export async function recordAccess(registrationId: number, kind: 'voucher' | 'free', username: string, mac: string | null): Promise<number> {
  const row = await queryOne<{ id: number }>(
    `INSERT INTO guest_accesses (registration_id, kind, username, mac) VALUES ($1, $2, $3, $4) RETURNING id`,
    [registrationId, kind, username, mac]);
  await query(`UPDATE guest_registrations SET last_access_at = NOW() WHERE id = $1`, [registrationId]);
  return row!.id;
}

/** When this CPF, or this phone, can have free access again; null for now. */
export async function nextFree(portal: Portal, hash: string, mac: string | null): Promise<Date | null> {
  const row = await queryOne<{ at: Date }>(
    `SELECT MAX(a.created_at) + make_interval(hours => $4) AS at
       FROM guest_accesses a JOIN guest_registrations r ON r.id = a.registration_id
      WHERE r.portal_id = $1 AND a.kind = 'free' AND (r.cpf_hash = $2 OR a.mac = $3)`,
    [portal.id, hash, mac, portal.config.free_every_hours]);
  return row?.at && row.at.getTime() > Date.now() ? row.at : null;
}

// ─── Free logins, a batch per router ─────────────────────────────────────────

interface Job { name: string; password: string; seconds: number; done: (e?: Error) => void }
const waiting = new Map<number, Job[]>();
const LOCK_TRIES = 10;

/** One connection makes every login asked for meanwhile: an event opens with many at once. */
async function drain(device: DeviceRow, server: string): Promise<void> {
  let release: (() => void) | null = null;
  for (let i = 0; i < LOCK_TRIES && !release; i++) {
    release = await tryDeviceLock(device.id);
    if (!release) await new Promise((r) => setTimeout(r, 1000));
  }
  if (!release) throw new Error('the router is busy with another change');
  const collector = new DeviceCollector(device);
  try {
    await collector.connect();
    const profile = (await collector.getHotspotUserProfiles()).find((p) => p['name'] === `${server}-guest`)?.['name'];
    for (let job = waiting.get(device.id)?.shift(); job; job = waiting.get(device.id)?.shift()) {
      try {
        // The deadline first: a login on the router without one would never end.
        await saveVouchers(device.id, [job.name], 'first_login', job.seconds, null);
        await collector.addHotspotUser({
          name: job.name, password: job.password, comment: FREE_COMMENT, 'limit-uptime': `${job.seconds}s`, ...(profile ? { profile } : {}),
        });
        job.done();
      } catch (e) {
        await forgetVoucher(device.id, job.name).catch(() => undefined);
        job.done(e as Error);
      }
    }
  } finally {
    collector.disconnect();
    release();
  }
}

/** Until nobody waits: some may ask while the last batch is ending. */
async function drainAll(device: DeviceRow, server: string): Promise<void> {
  while (waiting.get(device.id)?.length) {
    try {
      await drain(device, server);
    } catch (e) {
      for (const job of waiting.get(device.id)?.splice(0) ?? []) job.done(e as Error);
    }
  }
  waiting.delete(device.id);
}

export async function createFreeLogin(portal: Portal): Promise<{ username: string; password: string }> {
  const device = await queryOne<DeviceRow>(`SELECT * FROM devices WHERE id = $1`, [portal.device_id]);
  if (!device || !portal.router) throw new PortalError('Este Wi-Fi ainda não está pronto. Fale com o atendimento.', 503);
  const server = portal.router.server;
  const username = `g-${randomBytes(6).toString('hex')}`;
  const password = randomBytes(9).toString('hex');
  try {
    await new Promise<void>((resolve, reject) => {
      const job: Job = { name: username, password, seconds: portal.config.free_minutes * 60, done: (e) => (e ? reject(e) : resolve()) };
      const queue = waiting.get(device.id);
      if (queue) { queue.push(job); return; }
      waiting.set(device.id, [job]);
      void drainAll(device, server);
    });
  } catch (e) {
    console.warn(`[guest-portal] ${logSafe(device.name)}: ${logSafe((e as Error).message)}`);
    throw new PortalError('Não foi possível liberar agora. Tente de novo em um minuto.', 503);
  }
  return { username, password };
}

// ─── Where the guest goes to log in ──────────────────────────────────────────

const PRIVATE = /^(10\.\d{1,3}|192\.168|172\.(1[6-9]|2\d|3[01])|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7]))\.\d{1,3}\.\d{1,3}$/;

/**
 * The router's login address with the credentials. The address came in the
 * page's own link, so only one on a private network, or under the name this
 * router uses, is believed: a code must never be sent to a stranger's site.
 */
export function loginUrl(raw: unknown, router: PortalRouter | null, username: string, password: string): string {
  let url: URL | null = null;
  try { url = new URL(typeof raw === 'string' ? raw : ''); } catch { /* refused below */ }
  const ours = url && /^https?:$/.test(url.protocol) && !url.username && !url.password
    && (PRIVATE.test(url.hostname) || (router?.dns_name !== undefined && router.dns_name !== '' && url.hostname === router.dns_name.toLowerCase()));
  if (!url || !ours) throw new PortalError('Conecte-se ao Wi-Fi do local e abra esta página de novo.');
  url.search = '';
  url.hash = '';
  url.searchParams.set('username', username);
  url.searchParams.set('password', password);
  return url.href;
}

// ─── Connection records ──────────────────────────────────────────────────────

interface OpenRow { id: string; access_id: number; username: string; mac: string | null; ip: string | null }

async function watchDevice(device: DeviceRow, portalId: number): Promise<void> {
  const collector = new DeviceCollector(device);
  try {
    await collector.connect();
    const active = (await collector.getHotspotSessions()).filter((a) => a['user']);
    const open = await query<OpenRow>(
      `SELECT c.id, c.access_id, a.username, c.mac, c.ip FROM guest_connections c
         JOIN guest_accesses a ON a.id = c.access_id JOIN guest_registrations r ON r.id = a.registration_id
        WHERE r.portal_id = $1 AND c.ended_at IS NULL`, [portalId]);
    const same = (o: OpenRow, a: Record<string, string>) => o.username === a['user'] && o.mac === (a['mac-address'] ?? null) && o.ip === (a['address'] ?? null);
    const still = open.filter((o) => active.some((a) => same(o, a))).map((o) => o.id);
    if (still.length > 0) await query(`UPDATE guest_connections SET last_seen_at = NOW() WHERE id = ANY($1::bigint[])`, [still]);
    const over = open.filter((o) => !still.includes(o.id)).map((o) => o.id);
    if (over.length > 0) await query(`UPDATE guest_connections SET ended_at = last_seen_at WHERE id = ANY($1::bigint[])`, [over]);
    const fresh = active.filter((a) => !open.some((o) => same(o, a)));
    for (const a of fresh) {
      // The last registration that used this login; someone with an older kind of access has none.
      await query(
        `WITH access AS (
           SELECT a.id, a.registration_id FROM guest_accesses a JOIN guest_registrations r ON r.id = a.registration_id
            WHERE r.portal_id = $1 AND a.username = $2 ORDER BY (a.mac = $3) DESC NULLS LAST, a.id DESC LIMIT 1),
         seen AS (UPDATE guest_registrations SET last_access_at = NOW() WHERE id IN (SELECT registration_id FROM access))
         INSERT INTO guest_connections (access_id, mac, ip, started_at, last_seen_at)
         SELECT id, $3, $4, NOW() - make_interval(secs => $5), NOW() FROM access`,
        [portalId, a['user'], a['mac-address'] ?? null, a['address'] ?? null, rosDurationSeconds(a['uptime']) ?? 0]);
    }
    await clearFreeLogins(device, collector);
  } finally {
    collector.disconnect();
  }
}

/** Ended free logins off the router, so they don't pile up there. */
async function clearFreeLogins(device: DeviceRow, collector: DeviceCollector): Promise<void> {
  const ended = await query<{ name: string }>(
    `SELECT name FROM hotspot_vouchers WHERE device_id = $1 AND name LIKE 'g-%'
        AND (expired_at IS NOT NULL OR (first_used_at IS NULL AND created_at < NOW() - INTERVAL '1 day'))`, [device.id]);
  if (ended.length === 0) return;
  const release = await tryDeviceLock(device.id);
  if (!release) return;
  try {
    const users = await collector.getHotspotUsers();
    for (const { name } of ended) {
      const user = users.find((u) => u['name'] === name && u['comment'] === FREE_COMMENT);
      if (user) await collector.removeHotspotUser(user['.id']);
      await forgetVoucher(device.id, name);
    }
  } finally {
    release();
  }
}

let running = false;

/** Every minute: who is connected through a page that takes registrations. */
export async function watchConnections(): Promise<void> {
  if (running) return;
  running = true;
  try {
    const rows = await query<DeviceRow & { portal_id: number }>(
      `SELECT d.*, p.id AS portal_id FROM devices d JOIN guest_portals p ON p.device_id = d.id
        WHERE d.status = 'online' AND EXISTS (SELECT 1 FROM guest_registrations r WHERE r.portal_id = p.id)`);
    while (rows.length > 0) {
      await Promise.all(rows.splice(0, 5).map((d) => watchDevice(d, d.portal_id).catch((e) =>
        console.warn(`[guest-portal] ${logSafe(d.name)}: ${logSafe((e as Error).message)}`))));
    }
  } finally {
    running = false;
  }
}
