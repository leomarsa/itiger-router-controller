/**
 * PPP concentrators: the users registered on a router (/ppp secret), who is
 * connected (/ppp active) and how much each session has moved, worked out from
 * RouterOS readings. Pure, so every rule is tested without a device.
 *
 * Passwords are never read: the reads name the fields they want.
 */
import { rosDurationSeconds } from './rosDuration';

type Ros = Record<string, string>;
const yes = (v: string | undefined) => v === 'true' || v === 'yes';
const text = (v: string | undefined) => (v ?? '').trim() || null;
const count = (v: string | undefined) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
};

export const PPP_SERVICES = ['pppoe', 'l2tp', 'pptp', 'sstp', 'ovpn'] as const;

/** Read with every fast poll of a concentrator. */
export const PPP_ACTIVE_READ = {
  command: '/ppp/active/print',
  params: { '.proplist': '.id,name,service,caller-id,address,uptime,session-id,radius' },
};

// ─── The slow poll: who is registered, and which servers answer ──────────────

export interface PppServerRow { service: string; name: string; interface: string | null; enabled: boolean }

/**
 * The server settings, in PPP_SERVICES order. PPPoE has a row per interface;
 * the others are one setting (OpenVPN has a list from RouterOS 7.17).
 */
export function serversFrom(lists: Ros[][]): PppServerRow[] {
  return PPP_SERVICES.flatMap((service, i) => (lists[i] ?? []).map((r) => ({
    service,
    name: text(r['service-name']) ?? text(r['name']) ?? service,
    interface: text(r['interface']),
    enabled: r['enabled'] !== undefined ? yes(r['enabled']) : !yes(r['disabled']),
  })));
}

export interface PppUserRow {
  name: string; service: string; profile: string | null; remote_address: string | null; comment: string | null;
  disabled: boolean; last_caller_id: string | null; last_logged_out: string | null; last_disconnect_reason: string | null;
  bound_interface: string | null;
}

/** RouterOS writes 1970 for a user that has never logged out. */
const neverIsNull = (v: string | null) => (v && /1970/.test(v) ? null : v);

/**
 * The registered users. `bindings` are the static server interfaces (one kept
 * for a user under a name of its own), whose counters carry its traffic.
 * RouterOS allows a name twice, for different services: they are one user here,
 * off only when every entry is.
 */
export function usersFrom(secrets: Ros[], bindings: Ros[]): PppUserRow[] {
  const bound = new Map(bindings.filter((b) => !yes(b['dynamic']) && b['user'] && b['name']).map((b) => [b['user']!, b['name']!]));
  const out = new Map<string, PppUserRow>();
  for (const s of secrets) {
    const name = s['name'] ?? '';
    if (!name) continue;
    const disabled = yes(s['disabled']);
    const had = out.get(name);
    if (had && (disabled || !had.disabled)) continue;
    out.set(name, {
      name, service: text(s['service']) ?? 'any', profile: text(s['profile']), remote_address: text(s['remote-address']),
      comment: text(s['comment']), disabled, last_caller_id: text(s['last-caller-id']),
      last_logged_out: neverIsNull(text(s['last-logged-out'])), last_disconnect_reason: text(s['last-disconnect-reason']),
      bound_interface: bound.get(name) ?? null,
    });
  }
  return [...out.values()];
}

/** A router serves PPP when a server is on, someone is registered or someone is connected. */
export function isConcentrator(servers: PppServerRow[], users: PppUserRow[], active: Ros[]): boolean {
  return active.length > 0 || (servers.some((s) => s.enabled) && (users.length > 0 || servers.some((s) => s.enabled && s.service === 'pppoe')));
}

// ─── The fast poll: sessions ─────────────────────────────────────────────────

/** An open session as it is stored between polls. */
export interface OpenSession {
  id: number;
  session_key: string;
  interface: string | null;
  started_at: Date;
  last_seen_at: Date;
  /** The interface's counters at the last poll; from the router's side, rx is the client's upload. */
  last_rx: number | null;
  last_tx: number | null;
  upload_bytes: number;
  download_bytes: number;
}

export interface SessionNow {
  session_key: string;
  name: string;
  service: string;
  caller_id: string | null;
  address: string | null;
  interface: string | null;
  radius: boolean;
  started_at: Date;
  last_rx: number | null;
  last_tx: number | null;
  upload_bytes: number;
  download_bytes: number;
  /** bits/s since the last poll; null on the first one. */
  upload_bps: number | null;
  download_bps: number | null;
}

export interface SessionPlan {
  opened: SessionNow[];
  kept: (SessionNow & { id: number })[];
  /** Sessions no longer on the router, and when they ended as far as we know. */
  ended: { id: number; at: Date }[];
}

/** Each interface's counters, by name. */
type Counters = Map<string, { rx: number; tx: number }>;

export function countersFrom(interfaces: Ros[]): Counters {
  return new Map(interfaces.filter((i) => i['name']).map((i) => [i['name']!, { rx: count(i['rx-byte']), tx: count(i['tx-byte']) }]));
}

/**
 * A session's interface: the user's own when it has one, else the dynamic
 * `<l2tp-user>`. A user connected more than once has `<l2tp-user-1>` and so on,
 * and RouterOS doesn't say which session is on which, so none is guessed.
 */
function interfaceOf(service: string, name: string, times: number, bound: Map<string, string>, counters: Counters): string | null {
  if (times > 1) return null;
  const own = bound.get(name);
  if (own && counters.has(own)) return own;
  const dynamic = `<${service}-${name}>`;
  return counters.has(dynamic) ? dynamic : null;
}

/** RouterOS reuses ids, so a start this much later than the stored one is another session. */
const SAME_SESSION_MS = 30_000;
/** Not read for longer than this: the session ended somewhere in the gap, so its last sighting is the honest answer. */
const GAP_MS = 180_000;

export function planSessions(input: {
  active: Ros[]; open: OpenSession[]; counters: Counters; bound: Map<string, string>; now: Date;
}): SessionPlan {
  const { active, counters, bound, now } = input;
  const times = new Map<string, number>();
  for (const a of active) {
    const k = `${a['service']}\u0000${a['name']}`;
    times.set(k, (times.get(k) ?? 0) + 1);
  }
  const open = new Map(input.open.map((o) => [o.session_key, o]));
  const plan: SessionPlan = { opened: [], kept: [], ended: [] };
  const seen = new Set<string>();

  for (const a of active) {
    const service = text(a['service']) ?? 'ppp';
    const name = a['name'] ?? '';
    const key = [service, name, a['caller-id'] ?? '', a['session-id'] ?? '', a['.id'] ?? ''].join('|').slice(0, 400);
    if (seen.has(key)) continue;
    seen.add(key);
    const iface = interfaceOf(service, name, times.get(`${a['service']}\u0000${a['name']}`) ?? 1, bound, counters);
    const c = iface ? counters.get(iface) : undefined;
    const started = new Date(now.getTime() - (rosDurationSeconds(a['uptime']) ?? 0) * 1000);
    const row = {
      session_key: key, name, service, caller_id: text(a['caller-id']),
      address: a['address'] === '0.0.0.0' ? null : text(a['address']),
      interface: iface, radius: yes(a['radius']), started_at: started,
      last_rx: c?.rx ?? null, last_tx: c?.tx ?? null,
    };
    const was = open.get(key);
    if (was && started.getTime() - was.started_at.getTime() <= SAME_SESSION_MS) {
      const moved = c && was.last_rx !== null && was.last_tx !== null && was.interface === iface
        // A counter that went back was reset: what it shows now is all new.
        ? { up: c.rx >= was.last_rx ? c.rx - was.last_rx : c.rx, down: c.tx >= was.last_tx ? c.tx - was.last_tx : c.tx }
        : null;
      const secs = Math.max(1, (now.getTime() - was.last_seen_at.getTime()) / 1000);
      plan.kept.push({
        ...row, id: was.id, started_at: was.started_at,
        upload_bytes: was.upload_bytes + (moved?.up ?? 0), download_bytes: was.download_bytes + (moved?.down ?? 0),
        upload_bps: moved ? Math.round(moved.up * 8 / secs) : null, download_bps: moved ? Math.round(moved.down * 8 / secs) : null,
      });
    } else {
      // A dynamic interface is made with the session, so its counters are the
      // session's; a user's own interface keeps counting from before.
      const fresh = c && iface!.startsWith('<') ? c : null;
      plan.opened.push({ ...row, upload_bytes: fresh?.rx ?? 0, download_bytes: fresh?.tx ?? 0, upload_bps: null, download_bps: null });
    }
  }

  const kept = new Set(plan.kept.map((k) => k.id));
  for (const o of input.open) {
    if (kept.has(o.id)) continue;
    const gap = now.getTime() - o.last_seen_at.getTime() > GAP_MS;
    plan.ended.push({ id: o.id, at: gap ? o.last_seen_at : now });
  }
  return plan;
}

/** Totals for the history charts. */
export function sampleFrom(plan: SessionPlan): { online: number; pppoe: number; l2tp: number; upload_bps: number | null; download_bps: number | null } {
  const all = [...plan.kept, ...plan.opened];
  const rated = plan.kept.filter((s) => s.upload_bps !== null);
  const sum = (f: (s: SessionNow) => number | null) => rated.reduce((n, s) => n + (f(s) ?? 0), 0);
  return {
    online: all.length,
    pppoe: all.filter((s) => s.service === 'pppoe').length,
    l2tp: all.filter((s) => s.service === 'l2tp').length,
    // Nobody connected is no traffic; connected but not measured yet is not known.
    upload_bps: rated.length || !all.length ? sum((s) => s.upload_bps) : null,
    download_bps: rated.length || !all.length ? sum((s) => s.download_bps) : null,
  };
}

// ─── Alerts ──────────────────────────────────────────────────────────────────

export const DEFAULT_MASS_DROP_PERCENT = 30;
/** Fewer than this is people hanging up, whatever the percentage. */
export const MASS_DROP_MIN = 3;

export function massDrop(peak: number, online: number, percent: number): { lost: number; percent: number } | null {
  const lost = peak - online;
  if (peak <= 0 || lost < MASS_DROP_MIN) return null;
  const share = Math.round((lost / peak) * 100);
  return share >= percent ? { lost, percent: share } : null;
}
