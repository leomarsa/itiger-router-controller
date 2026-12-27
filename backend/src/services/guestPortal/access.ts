import { randomBytes } from 'crypto';
import { query, queryOne } from '../../config/database';
import { DeviceCollector, type DeviceRow } from '../mikrotik/DeviceCollector';
import { tryDeviceLock } from '../changeGuard/deviceLock';
import { forgetVoucher, saveVouchers } from '../guestVouchers';
import { rosDurationSeconds } from '../../utils/rosDuration';
import { logSafe } from '../../utils/logSafe';
import { PortalError } from './config';
import type { Portal, PortalRouter } from './store';
import { noteDeadlines, noteRouterLimits } from './usage';

/**
 * Getting a registered guest online, and the record of when they were.
 *
 * A voucher is only noted here: the router itself says whether it is good, so
 * this server can't be used to try codes. For free access the manager creates
 * the login on the router first.
 */
const SHORT = {
  free: { prefix: 'g-', comment: 'cadastro grátis' },
  pay: { prefix: 'p-', comment: 'tempo para pagar o Pix' },
} as const;
/** Starts the comment of a login that was bought; its sale comes after it. */
export const BOUGHT = 'pix ';
const MADE_HERE = /^(cadastro grátis$|tempo para pagar o Pix$|pix )/;

export async function recordAccess(registrationId: number, kind: 'voucher' | 'free' | 'pay' | 'pix', username: string, mac: string | null): Promise<number> {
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

// ─── Logins on the router, a batch per connection ────────────────────────────

type Work = (c: DeviceCollector) => Promise<void>;
interface Job { work: Work; done: (e?: Error) => void }
const waiting = new Map<number, Job[]>();
const LOCK_TRIES = 10;

/** One connection does everything asked for meanwhile: an event opens with many at once. */
async function drain(device: DeviceRow): Promise<void> {
  let release: (() => void) | null = null;
  for (let i = 0; i < LOCK_TRIES && !release; i++) {
    release = await tryDeviceLock(device.id);
    if (!release) await new Promise((r) => setTimeout(r, 1000));
  }
  if (!release) throw new Error('the router is busy with another change');
  const collector = new DeviceCollector(device);
  try {
    await collector.connect();
    for (let job = waiting.get(device.id)?.shift(); job; job = waiting.get(device.id)?.shift()) {
      await job.work(collector).then(() => job.done(), job.done);
    }
  } finally {
    collector.disconnect();
    release();
  }
}

/** Until nobody waits: some may ask while the last batch is ending. */
async function drainAll(device: DeviceRow): Promise<void> {
  while (waiting.get(device.id)?.length) {
    try {
      await drain(device);
    } catch (e) {
      for (const job of waiting.get(device.id)?.splice(0) ?? []) job.done(e as Error);
    }
  }
  waiting.delete(device.id);
}

export function onRouter(device: DeviceRow, work: Work): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    const job: Job = { work, done: (e) => (e ? reject(e) : resolve()) };
    const queue = waiting.get(device.id);
    if (queue) { queue.push(job); return; }
    waiting.set(device.id, [job]);
    void drainAll(device);
  });
}

export interface Login {
  name: string; password: string; seconds: number; comment: string;
  /** Set when `seconds` is time online: how long, from the first login, there is to use it. */
  useWithin?: number | null;
  /** What was bought; without it, the hotspot's own guest profile. */
  limits?: { down_mbps: number | null; up_mbps: number | null; max_devices: number };
}

/** The user profile with these limits, made when the router doesn't have it yet. */
async function profileFor(c: DeviceCollector, server: string, limits: Login['limits']): Promise<string | undefined> {
  const profiles = await c.getHotspotUserProfiles();
  const own = profiles.find((p) => p['name'] === `${server}-guest`);
  if (!limits || (limits.down_mbps === null && limits.max_devices === 1)) return own?.['name'];
  const { down_mbps: down, up_mbps: up, max_devices: devices } = limits;
  const name = `${server}-${down === null ? 'guest' : `${down}M-${up}M`}-${devices}`;
  if (!profiles.some((p) => p['name'] === name)) {
    // RouterOS counts from its own side: what it receives (upload) comes first.
    const rate = down === null ? own?.['rate-limit'] : `${up}M/${down}M`;
    await c.addHotspotUserProfile({ name, 'shared-users': String(devices), ...(rate ? { 'rate-limit': rate } : {}) });
  }
  return name;
}

/** Make a login that has a deadline. Asked twice for the same one, it is made once. */
export async function createLogin(device: DeviceRow, server: string, login: Login): Promise<void> {
  await onRouter(device, async (c) => {
    if ((await c.getHotspotUsers()).some((u) => u['name'] === login.name && u['comment'] === login.comment)) return;
    const profile = await profileFor(c, server, login.limits);
    // The deadline first: a login on the router without one would never end.
    await saveVouchers(device.id, [login.name], 'first_login', login.useWithin ?? login.seconds, null, login.useWithin ? login.seconds : null);
    try {
      await c.addHotspotUser({
        name: login.name, password: login.password, comment: login.comment, 'limit-uptime': `${login.seconds}s`, ...(profile ? { profile } : {}),
      });
    } catch (e) {
      await forgetVoucher(device.id, login.name).catch(() => undefined);
      throw e;
    }
  });
}

export async function routerOf(portal: Portal): Promise<{ device: DeviceRow; server: string }> {
  const device = await queryOne<DeviceRow>(`SELECT * FROM devices WHERE id = $1`, [portal.device_id]);
  if (!device || !portal.router) throw new PortalError('Este Wi-Fi ainda não está pronto. Fale com o atendimento.', 503);
  return { device, server: portal.router.server };
}

/** A login of a few minutes that nobody types: free access, or the time to pay. */
export async function createShortLogin(portal: Portal, kind: keyof typeof SHORT, minutes: number): Promise<{ username: string; password: string }> {
  const { device, server } = await routerOf(portal);
  // eslint-disable-next-line security/detect-object-injection -- kind is one of SHORT's own
  const { prefix, comment } = SHORT[kind];
  const username = `${prefix}${randomBytes(6).toString('hex')}`;
  const password = randomBytes(9).toString('hex');
  try {
    await createLogin(device, server, { name: username, password, seconds: minutes * 60, comment });
  } catch (e) {
    console.warn(`[guest-portal] ${logSafe(device.name)}: ${logSafe((e as Error).message)}`);
    throw new PortalError('Não foi possível liberar agora. Tente de novo em um minuto.', 503);
  }
  return { username, password };
}

/**
 * Put a phone that is on the hotspot online, without its browser having to
 * open the router's address. False when the router doesn't see that phone or
 * refuses it: the login address is still there for that.
 */
export async function letIn(device: DeviceRow, mac: string | null, username: string, password: string): Promise<boolean> {
  if (!mac) return false;
  let online = false;
  await onRouter(device, async (c) => { online = await c.loginHotspotHost(mac, username, password); })
    .catch((e) => console.warn(`[guest-portal] ${logSafe(device.name)}: ${logSafe((e as Error).message)}`));
  return online;
}

// ─── Where the guest goes to log in ──────────────────────────────────────────

const PRIVATE = /^(10\.\d{1,3}|192\.168|172\.(1[6-9]|2\d|3[01])|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7]))\.\d{1,3}\.\d{1,3}$/;

/**
 * The router's login address with the credentials. The address came in the
 * page's own link, so only one on a private network, or under the name this
 * router uses, is believed: a code must never be sent to a stranger's site.
 */
export function loginUrl(raw: unknown, router: PortalRouter | null, username: string, password: string, then?: string): string {
  let url: URL | null = null;
  try { url = new URL(typeof raw === 'string' ? raw : ''); } catch { /* refused below */ }
  const ours = url && /^https?:$/.test(url.protocol) && !url.username && !url.password
    && (PRIVATE.test(url.hostname) || (router?.dns_name !== undefined && router.dns_name !== '' && url.hostname === router.dns_name.toLowerCase()));
  if (!url || !ours) throw new PortalError('Conecte-se ao Wi-Fi do local e abra esta página de novo.');
  url.search = '';
  url.hash = '';
  url.searchParams.set('username', username);
  url.searchParams.set('password', password);
  if (then) url.searchParams.set('dst', then);
  return url.href;
}

// ─── Connection records ──────────────────────────────────────────────────────

interface OpenRow { id: string; username: string; mac: string | null; ip: string | null; started_at: Date; data: number }

/** Two minutes: more than a slow router's answer, less than leaving and coming back unnoticed. */
const SAME_START_MS = 120_000;
const secondsOnline = (a: Record<string, string>): number => rosDurationSeconds(a['uptime']) ?? 0;
const bytesOf = (a: Record<string, string>): number => Number(a['bytes-in'] ?? 0) + Number(a['bytes-out'] ?? 0);

/** `keepData`: the page's notice says the amount of data is kept (keep_usage). */
async function watchDevice(device: DeviceRow, portalId: number, keepData: boolean): Promise<void> {
  const collector = new DeviceCollector(device);
  try {
    await collector.connect();
    const active = (await collector.getHotspotSessions()).filter((a) => a['user']);
    const open = await query<OpenRow>(
      `SELECT c.id, a.username, c.mac, c.ip, c.started_at, (COALESCE(c.downloaded, 0) + COALESCE(c.uploaded, 0))::float8 AS data FROM guest_connections c
         JOIN guest_accesses a ON a.id = c.access_id JOIN guest_registrations r ON r.id = a.registration_id
        WHERE r.portal_id = $1 AND c.ended_at IS NULL`, [portalId]);
    // A phone that left and came back within the minute starts counting again from zero: another connection.
    const same = (o: OpenRow, a: Record<string, string>) => o.username === a['user'] && o.mac === (a['mac-address'] ?? null) && o.ip === (a['address'] ?? null)
      && Math.abs(Date.now() - secondsOnline(a) * 1000 - o.started_at.getTime()) < SAME_START_MS && bytesOf(a) >= o.data;
    const still = open.flatMap((o) => { const a = active.find((s) => same(o, s)); return a ? [{ id: o.id, a }] : []; });
    // The router counts from its own side: what it receives is the guest's upload.
    const data = (a: Record<string, string>, key: 'bytes-in' | 'bytes-out') => (keepData ? Number(a[key] ?? 0) : null);
    if (still.length > 0) {
      await query(
        `UPDATE guest_connections c SET last_seen_at = NOW(), downloaded = COALESCE(s.down, c.downloaded), uploaded = COALESCE(s.up, c.uploaded)
           FROM unnest($1::bigint[], $2::bigint[], $3::bigint[]) AS s(id, down, up) WHERE c.id = s.id`,
        [still.map((s) => s.id), still.map((s) => data(s.a, 'bytes-out')), still.map((s) => data(s.a, 'bytes-in'))]);
    }
    const over = open.filter((o) => !still.some((s) => s.id === o.id));
    if (over.length > 0) await query(`UPDATE guest_connections SET ended_at = last_seen_at WHERE id = ANY($1::bigint[])`, [over.map((o) => o.id)]);
    const fresh = active.filter((a) => !open.some((o) => same(o, a)));
    for (const a of fresh) {
      // The last registration that used this login; someone with an older kind of access has none.
      await query(
        `WITH access AS (
           SELECT a.id, a.registration_id FROM guest_accesses a JOIN guest_registrations r ON r.id = a.registration_id
            WHERE r.portal_id = $1 AND a.username = $2 ORDER BY (a.mac = $3) DESC NULLS LAST, a.id DESC LIMIT 1),
         seen AS (UPDATE guest_registrations SET last_access_at = NOW() WHERE id IN (SELECT registration_id FROM access))
         INSERT INTO guest_connections (access_id, mac, ip, started_at, last_seen_at, downloaded, uploaded)
         SELECT id, $3, $4, NOW() - make_interval(secs => $5), NOW(), $6, $7 FROM access`,
        [portalId, a['user'], a['mac-address'] ?? null, a['address'] ?? null, secondsOnline(a), data(a, 'bytes-out'), data(a, 'bytes-in')]);
    }
    await noteRouterLimits(portalId, device.id, collector, active, [...new Set([...active.map((a) => a['user']!), ...over.map((o) => o.username)])], keepData);
    await clearEndedLogins(device, collector);
  } finally {
    collector.disconnect();
  }
}

/** Ended short and bought logins off the router, so they don't pile up there. */
async function clearEndedLogins(device: DeviceRow, collector: DeviceCollector): Promise<void> {
  const ended = await query<{ name: string }>(
    `SELECT name FROM hotspot_vouchers WHERE device_id = $1 AND (
        ((name LIKE 'g-%' OR name LIKE 'p-%') AND (expired_at IS NOT NULL OR (first_used_at IS NULL AND created_at < NOW() - INTERVAL '1 day')))
        OR (expired_at < NOW() - INTERVAL '1 day' AND name IN (SELECT code FROM guest_purchases WHERE device_id = $1)))`, [device.id]);
  if (ended.length === 0) return;
  const release = await tryDeviceLock(device.id);
  if (!release) return;
  try {
    const users = await collector.getHotspotUsers();
    for (const { name } of ended) {
      const user = users.find((u) => u['name'] === name && MADE_HERE.test(u['comment'] ?? ''));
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
    await noteDeadlines();
    const rows = await query<DeviceRow & { portal_id: number; keep_usage: boolean }>(
      `SELECT d.*, p.id AS portal_id, COALESCE((p.config->>'keep_usage')::boolean, FALSE) AS keep_usage FROM devices d JOIN guest_portals p ON p.device_id = d.id
        WHERE d.status = 'online' AND EXISTS (SELECT 1 FROM guest_registrations r WHERE r.portal_id = p.id)`);
    while (rows.length > 0) {
      await Promise.all(rows.splice(0, 5).map((d) => watchDevice(d, d.portal_id, d.keep_usage).catch((e) =>
        console.warn(`[guest-portal] ${logSafe(d.name)}: ${logSafe((e as Error).message)}`))));
    }
  } finally {
    running = false;
  }
}
