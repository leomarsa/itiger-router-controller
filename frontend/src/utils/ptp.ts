import type { PtpEnd, PtpLink, PtpPoint } from '../services/api';
import { LOCALE } from '../i18n/language';

/** What the Enlaces PtP page shows. Its texts are ours, so they are written in Portuguese. */
export type LinkState = 'up' | 'weak' | 'down' | 'stale';
export const STATE_NAMES: Record<LinkState, string> = { up: 'No ar', weak: 'Sinal baixo', down: 'Fora do ar', stale: 'Sem leitura' };

/** Readings older than this are not "now", as on the server. */
export const STALE_MS = 180_000;
/** dB below its usual signal that marks a link, as the alert does unless changed. */
export const WEAK_DB = 8;

const isFresh = (e: PtpEnd, now: number) => e.reading !== null && now - new Date(e.reading.at).getTime() < STALE_MS;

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

export const dbm = (n: number | null | undefined) => (n == null ? '—' : `${Math.round(n)} dBm`);
export const rate = (mbps: number | null | undefined) => (mbps == null ? '—'
  : mbps >= 1000 ? `${(mbps / 1000).toLocaleString(LOCALE, { maximumFractionDigits: 1 })} Gbps` : `${mbps.toLocaleString(LOCALE, { maximumFractionDigits: mbps < 100 ? 1 : 0 })} Mbps`);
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
    .filter(({ link: l }) => !q || [l.ssid, l.ap.name, l.station.name, l.ap.mac, l.station.mac].some((v) => v && plain(v).includes(q)))
    .sort((a, b) => RANK[a.state] - RANK[b.state] || endName(a.link.ap).localeCompare(endName(b.link.ap), LOCALE, { numeric: true })
      || endName(a.link.station).localeCompare(endName(b.link.station), LOCALE, { numeric: true }));
}

/** One row per moment, with both ends, for the charts. */
export function chartRows(points: PtpPoint[], of: 'signal' | 'tx_rate'): { t: number; ap: number | null; station: number | null }[] {
  const rows = new Map<number, { t: number; ap: number | null; station: number | null }>();
  for (const p of points) {
    const t = new Date(p.time).getTime();
    const row = rows.get(t) ?? { t, ap: null, station: null };
    row[p.side] = p[of];
    rows.set(t, row);
  }
  return [...rows.values()].sort((a, b) => a.t - b.t);
}
