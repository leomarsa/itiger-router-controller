import type { PppClient, PppConcentrator, PppHealth, VitalsHistory } from '../services/api';
import { EN, LOCALE } from '../i18n/language';

/** What the Concentrador PPPoE page shows. Its texts are ours, so they are written in Portuguese. */
export const SERVICE_NAMES: Record<string, string> = { pppoe: 'PPPoE', l2tp: 'L2TP', pptp: 'PPTP', sstp: 'SSTP', ovpn: 'OpenVPN', any: 'Qualquer' };
export const serviceName = (s: string) => SERVICE_NAMES[s] ?? s.toUpperCase();

export type ClientState = 'online' | 'offline' | 'disabled';
export const STATE_NAMES: Record<ClientState, string> = { online: 'Conectado', offline: 'Desconectado', disabled: 'Desativado' };

/** Connected wins: a user switched off keeps the session it has until it ends. */
export const stateOf = (c: PppClient): ClientState => (c.session_id !== null ? 'online' : c.disabled ? 'disabled' : 'offline');

const number = (n: number, digits: number) => n.toLocaleString(LOCALE, { minimumFractionDigits: digits, maximumFractionDigits: digits });

function scaled(n: number, step: number, units: string[]): string {
  let i = 0;
  let v = Math.max(0, n);
  while (v >= step && i < units.length - 1) { v /= step; i++; }
  return `${number(v, i === 0 || v >= 100 ? 0 : 1)} ${units[i]}`;
}
/** Decimal, as links are sold: 12,4 Mbps. */
export const bitRate = (bps: number) => scaled(bps, 1000, ['bps', 'Kbps', 'Mbps', 'Gbps', 'Tbps']);
export const volume = (bytes: number) => scaled(bytes, 1024, ['B', 'KB', 'MB', 'GB', 'TB']);

/** The two largest units: "3 d 4 h", "12 min". */
export function lasted(ms: number): string {
  const min = Math.floor(Math.max(0, ms) / 60_000);
  if (min < 1) return 'menos de 1 min';
  const d = Math.floor(min / 1440);
  const h = Math.floor((min % 1440) / 60);
  const m = min % 60;
  if (d) return h ? `${d} d ${h} h` : `${d} d`;
  if (h) return m ? `${h} h ${m} min` : `${h} h`;
  return `${m} min`;
}

/** How long since a moment. */
export const secondsSince = (iso: string) => (Date.now() - new Date(iso).getTime()) / 1000;
export const since = (iso: string) => lasted(secondsSince(iso) * 1000);

/** "2026-12-24 18:03:10" or "dec/24/2026 18:03:10", the router's own clock, as 24/12/2026 18:03, or 2026-12-24 18:03 in English. */
export function routerTime(raw: string | null): string | null {
  if (!raw) return null;
  const months = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
  const iso = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}:\d{2})/.exec(raw);
  if (iso) return EN ? `${iso[1]}-${iso[2]}-${iso[3]} ${iso[4]}` : `${iso[3]}/${iso[2]}/${iso[1]} ${iso[4]}`;
  const old = /^([a-z]{3})\/(\d{2})\/(\d{4}) (\d{2}:\d{2})/i.exec(raw);
  const month = old ? months.indexOf(old[1]!.toLowerCase()) + 1 : 0;
  if (!old || !month) return raw;
  const mm = String(month).padStart(2, '0');
  return EN ? `${old[3]}-${mm}-${old[2]} ${old[4]}` : `${old[2]}/${mm}/${old[3]} ${old[4]}`;
}

export type Level = 'ok' | 'high' | 'critical';
export const LEVEL_NAMES: Record<Level, string> = { ok: 'Normal', high: 'Alta', critical: 'Muito alta' };
/** The limit is the one that marks the router degraded. */
export const heatLevel = (celsius: number, limit: number): Level => (celsius >= limit ? 'critical' : celsius >= limit - 10 ? 'high' : 'ok');

const SENSORS: Record<string, string> = {
  cpu_temperature: 'CPU', temperature: 'Placa', board_temperature: 'Placa', board_temperature1: 'Placa', board_temperature2: 'Placa 2',
  switch_temperature: 'Switch', sfp_temperature: 'SFP', phy_temperature: 'PHY',
};
const sensorName = (s: string) => SENSORS[s] ?? s.replace(/_?temperature_?/, ' ').replace(/_/g, ' ').trim();

/** The processor's temperature when the router has it, else its hottest sensor, and which sensors there are. */
export function mainTemperature(h: Pick<PppHealth, 'temperatures'>): { value: number; sensors: string } | null {
  const sorted = [...h.temperatures].sort((a, b) => Number(b.sensor === 'cpu_temperature') - Number(a.sensor === 'cpu_temperature') || b.value - a.value);
  const main = sorted[0];
  if (!main) return null;
  const sensors = sorted.length === 1 ? sensorName(main.sensor)
    : sorted.slice(0, 3).map((t) => `${sensorName(t.sensor)} ${Math.round(t.value)} °C`).join(', ');
  return { value: main.value, sensors };
}

/** The sensor the temperature card shows, over time: the processor's, else the hottest at the last reading. */
export function temperatureSeries(points: VitalsHistory['temperatures']): { sensor: string; points: { time: string; value: number }[] } | null {
  const last = points[points.length - 1];
  if (!last) return null;
  const seen = points.some((p) => p.sensors.cpu_temperature !== undefined);
  const key = seen ? 'cpu_temperature' : Object.entries(last.sensors).sort((a, b) => b[1] - a[1])[0]?.[0];
  if (!key) return null;
  return { sensor: sensorName(key), points: points.flatMap((p) => (p.sensors[key] === undefined ? [] : [{ time: p.time, value: p.sensors[key]! }])) };
}

export type SortKey = 'client' | 'service' | 'address' | 'time' | 'download' | 'upload' | 'used';
export interface ClientFilter { state: 'all' | ClientState | 'watched'; service: string; search: string }

/** One page of a list. A page past the end, after the list got shorter, is the last one. */
export function pageOf<T>(rows: T[], page: number, size: number): { rows: T[]; page: number; pages: number; from: number; to: number } {
  const pages = Math.max(1, Math.ceil(rows.length / size));
  const at = Math.min(Math.max(1, page), pages);
  const start = (at - 1) * size;
  const cut = rows.slice(start, start + size);
  return { rows: cut, page: at, pages, from: cut.length ? start + 1 : 0, to: start + cut.length };
}

const plain = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

export function filterClients(clients: PppClient[], f: ClientFilter): PppClient[] {
  const q = plain(f.search.trim());
  return clients.filter((c) => {
    if (f.state === 'watched' ? !c.watched : f.state !== 'all' && stateOf(c) !== f.state) return false;
    if (f.service && (c.service ?? c.user_service) !== f.service) return false;
    return !q || [c.name, c.comment, c.profile, c.address, c.remote_address, c.caller_id, c.last_caller_id].some((v) => v && plain(v).includes(q));
  });
}

const RANK: Record<ClientState, number> = { online: 0, offline: 1, disabled: 2 };
const ipNumber = (ip: string | null) => (ip && /^\d+(\.\d+){3}$/.test(ip) ? ip.split('.').reduce((n, x) => n * 256 + Number(x), 0) : null);

/** Sorted by a column; whoever has nothing there goes last, either way. */
export function sortClients(clients: PppClient[], key: SortKey, dir: 'asc' | 'desc'): PppClient[] {
  const byName = (a: PppClient, b: PppClient) => a.name.localeCompare(b.name, LOCALE, { numeric: true });
  const valueOf = (c: PppClient): number | string | null => {
    switch (key) {
      case 'service': return serviceName(c.service ?? c.user_service);
      case 'address': return ipNumber(c.address);
      // How long it has been as it is, connected or not.
      case 'time': { const t = c.started_at ?? c.offline_since; return t ? Date.now() - new Date(t).getTime() : null; }
      case 'download': return c.download_bps;
      case 'upload': return c.upload_bps;
      case 'used': return c.session_id === null ? null : (c.download_bytes ?? 0) + (c.upload_bytes ?? 0);
      default: return null;
    }
  };
  const sign = dir === 'asc' ? 1 : -1;
  return [...clients].sort((a, b) => {
    if (key === 'client') return RANK[stateOf(a)] - RANK[stateOf(b)] || sign * byName(a, b);
    const x = valueOf(a);
    const y = valueOf(b);
    if (x === null || y === null) return (x === null ? 1 : 0) - (y === null ? 1 : 0) || byName(a, b);
    const d = typeof x === 'string' ? x.localeCompare(String(y)) : x - Number(y);
    return sign * d || byName(a, b);
  });
}

/** Readings older than this are not "now". */
export const STALE_MS = 180_000;
export function isStale(c: Pick<PppConcentrator, 'sessions_read_at' | 'device_status'>, now = Date.now()): boolean {
  return c.device_status === 'offline' || !c.sessions_read_at || now - new Date(c.sessions_read_at).getTime() > STALE_MS;
}
