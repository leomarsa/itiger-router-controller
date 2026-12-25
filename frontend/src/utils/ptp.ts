import type { PppHealth, PtpEnd, PtpLink, PtpPoint } from '../services/api';
import { LOCALE } from '../i18n/language';
import { heatLevel, mainTemperature, since } from './ppp';

/** What the Enlaces PtP page shows. Its texts are ours, so they are written in Portuguese. */
export type Side = PtpPoint['side'];
export const SIDE_NAMES: Record<Side, string> = { ap: 'AP', station: 'Station' };
export const SIDE_COLORS: Record<Side, string> = { ap: 'var(--ppp-down)', station: 'var(--ppp-up)' };
/** The same colours as text, a little closer to the ink so they can be read. */
export const SIDE_TEXT: Record<Side, string> = { ap: 'color-mix(in srgb, var(--ppp-down) 88%, var(--ink))', station: 'color-mix(in srgb, var(--ppp-up) 82%, var(--ink))' };

export type LinkState = 'up' | 'weak' | 'down' | 'stale';
export const STATE_NAMES: Record<LinkState, string> = { up: 'No ar', weak: 'Sinal baixo', down: 'Fora do ar', stale: 'Sem leitura' };

/** Readings older than this are not "now", as on the server. */
export const STALE_MS = 180_000;
/** dB below its usual signal that marks a link, as the alert does unless changed. */
export const WEAK_DB = 8;

export const isFresh = (e: PtpEnd, now = Date.now()) => e.reading !== null && now - new Date(e.reading.at).getTime() < STALE_MS;

/** dB lost against the usual signal of this end; negative is better than usual. */
export function signalLoss(e: PtpEnd): number | null {
  const signal = e.reading?.connected ? e.reading.signal_dbm : null;
  const usual = e.usual?.signal;
  return signal == null || usual == null ? null : Math.round(usual - signal);
}

export function stateOf(l: PtpLink, now = Date.now()): LinkState {
  // The other site's end isn't sent, so the link's own state is all there is.
  const hidden = l.ap.other_site || l.station.other_site;
  if (!isFresh(l.ap, now) && !isFresh(l.station, now) && !hidden) return 'stale';
  if (!l.up) return 'down';
  return [l.ap, l.station].some((e) => isFresh(e, now) && (signalLoss(e) ?? 0) >= WEAK_DB) ? 'weak' : 'up';
}

export const endName = (e: PtpEnd): string => (e.other_site ? 'Equipamento de outro site' : e.name?.trim() || e.mac || 'Não identificado');

export const dbm = (n: number | null | undefined) => (n == null ? '—' : `${Math.round(n)} dBm`.replace('-', '−'));
export const rate = (mbps: number | null | undefined) => (mbps == null ? '—'
  : mbps >= 1000 ? `${(mbps / 1000).toLocaleString(LOCALE, { maximumFractionDigits: 1 })} Gbps` : `${mbps.toLocaleString(LOCALE, { maximumFractionDigits: mbps < 100 ? 1 : 0 })} Mbps`);
/** Both transmit rates, with one unit when they share it: 650 ↔ 650 Mbps. */
export function rateParts(ap: number | null, station: number | null): { ap: string; station: string; unit: string } {
  const [a, b] = [rate(ap), rate(station)];
  const [x, y] = [a, b].map((v) => v.split(' ')[1]);
  const unit = x ?? y ?? '';
  if (x && y && x !== y) return { ap: a, station: b, unit: '' };
  return { ap: a.split(' ')[0]!, station: b.split(' ')[0]!, unit };
}
export const percent = (n: number | null | undefined) => (n == null ? null : `${Math.round(n)}%`);
/** Where a signal sits from -100 to -30 dBm, in percent. */
export const signalLevel = (signal: number) => Math.min(100, Math.max(0, ((signal + 100) / 70) * 100));
/**
 * The ring of an end: its receive CCQ; the quality a 60 GHz radio gives
 * instead; or the signal itself, on radios that give neither.
 */
export function gaugeOf(e: PtpEnd): { of: 'rx_ccq' | 'signal_quality' | 'signal'; name: string; value: string; level: number } | null {
  const r = e.reading;
  if (!r?.connected) return null;
  if (r.rx_ccq !== null) return { of: 'rx_ccq', name: 'CCQ RX', value: percent(r.rx_ccq)!, level: r.rx_ccq };
  if (r.signal_quality !== null) return { of: 'signal_quality', name: 'Qualidade', value: percent(r.signal_quality)!, level: r.signal_quality };
  return r.signal_dbm === null ? null : { of: 'signal', name: 'Nível do sinal', value: percent(signalLevel(r.signal_dbm))!, level: signalLevel(r.signal_dbm) };
}
export const distance = (m: number | null | undefined) => (m == null ? null
  : m >= 1000 ? `${(m / 1000).toLocaleString(LOCALE, { maximumFractionDigits: 2 })} km` : `${m.toLocaleString(LOCALE, { maximumFractionDigits: 0 })} m`);

const PACKAGES: Record<string, string> = { wireless: 'wireless', wifi: 'wifi', wifiwave2: 'wifiwave2', w60g: '60 GHz' };
export const packageName = (p: string | undefined) => (p ? PACKAGES[p] ?? p : null);

const RANK: Record<LinkState, number> = { down: 0, weak: 1, stale: 2, up: 3 };
const plain = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** The links of a state that match a search, what needs attention first. */
export function listLinks(links: PtpLink[], state: LinkState | 'all', search: string, now = Date.now()): { link: PtpLink; state: LinkState }[] {
  const q = plain(search.trim());
  return links.map((link) => ({ link, state: stateOf(link, now) }))
    .filter((r) => state === 'all' || r.state === state)
    .filter(({ link: l }) => !q || [l.nickname, l.ssid, l.ap.name, l.station.name, l.ap.mac, l.station.mac].some((v) => v && plain(v).includes(q)))
    .sort((a, b) => RANK[a.state] - RANK[b.state] || endName(a.link.ap).localeCompare(endName(b.link.ap), LOCALE, { numeric: true })
      || endName(a.link.station).localeCompare(endName(b.link.station), LOCALE, { numeric: true }));
}

export interface ChartRow { t: number; ap: number | null; station: number | null }

/** One row per moment, with both ends, for the charts. A row with nothing in the middle of each drop breaks the lines there. */
export function chartRows(points: PtpPoint[], of: 'signal' | 'tx_rate', down: { from: number; to: number }[] = []): ChartRow[] {
  const rows = new Map<number, ChartRow>();
  for (const p of points) {
    const t = new Date(p.time).getTime();
    const row = rows.get(t) ?? { t, ap: null, station: null };
    row[p.side] = p[of];
    rows.set(t, row);
  }
  for (const d of down) {
    const t = Math.round((d.from + d.to) / 2);
    if (!rows.has(t)) rows.set(t, { t, ap: null, station: null });
  }
  return [...rows.values()].sort((a, b) => a.t - b.t);
}

/** The drops inside what the charts show, cut at its edges. One still going on lasts until now. */
export function dropsWithin(points: PtpPoint[], outages: { started_at: string; ended_at: string | null }[], now = Date.now()): { from: number; to: number }[] {
  if (!points.length) return [];
  const start = new Date(points[0]!.time).getTime();
  return outages.map((o) => ({ from: Math.max(start, new Date(o.started_at).getTime()), to: o.ended_at ? new Date(o.ended_at).getTime() : now }))
    .filter((d) => d.to > d.from).sort((a, b) => a.from - b.from);
}

/**
 * Even marks for a rate axis, with room around the rates. A rate often stays
 * still, and an axis fitted to it would repeat one number.
 */
export function rateTicks(rows: ChartRow[]): number[] {
  const rates = rows.flatMap((r) => [r.ap, r.station]).filter((n): n is number => n !== null);
  if (!rates.length) return [];
  const [low, high] = [Math.min(...rates) * 0.9, Math.max(...rates) * 1.05];
  // From 1 Gbps on the marks are written in tenths of a Gbps.
  const step = [1, 2, 5, 10, 20, 25, 50, 100, 200, 500, 1000, 2000].find((n) => (high < 1000 || n >= 100) && (high - low) / n <= 4) ?? 5000;
  const first = Math.floor(low / step);
  return Array.from({ length: Math.ceil(high / step) - first + 1 }, (_, i) => (first + i) * step);
}

export interface HealthFact { of: 'cpu' | 'memory' | 'temperature' | 'voltage' | 'uptime'; name: string; value: string; high: boolean }
/** From here on, in percent, CPU and memory are marked, as on the device's own page. */
const BUSY = 80;

/** What a radio tells about itself; what it doesn't tell is left out. */
export function healthFacts(h: PppHealth): HealthFact[] {
  const memory = h.memory_used !== null && h.memory_total ? (h.memory_used / h.memory_total) * 100 : null;
  const heat = mainTemperature(h);
  const facts: (Omit<HealthFact, 'value'> & { value: string | null })[] = [
    { of: 'cpu', name: 'CPU', value: percent(h.cpu), high: (h.cpu ?? 0) > BUSY },
    { of: 'memory', name: 'Memória', value: percent(memory), high: (memory ?? 0) > BUSY },
    { of: 'temperature', name: 'Temperatura', value: heat && `${Math.round(heat.value)} °C`, high: heat !== null && heatLevel(heat.value, h.temperature_limit) !== 'ok' },
    { of: 'voltage', name: 'Tensão', value: h.voltage === null ? null : `${h.voltage.toLocaleString(LOCALE, { maximumFractionDigits: 1 })} V`, high: false },
    { of: 'uptime', name: 'Ligado há', value: h.status === 'online' && h.boot_at ? since(h.boot_at) : null, high: false },
  ];
  return facts.filter((f): f is HealthFact => f.value !== null);
}
