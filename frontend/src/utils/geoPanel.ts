import type { Device } from '../types';
import { displayState, type DisplayState } from './deviceState';
import { LOCALE } from '../i18n/language';

/**
 * What the GEO panel's map shows. Texts here are ours, so they are written in
 * Portuguese, not translated from upstream's.
 */
export const GEO_STATE_NAMES: Record<DisplayState, string> = {
  online: 'Online',
  degraded: 'Com alerta',
  offline: 'Offline',
  'expected-offline': 'Offline (previsto)',
  unknown: 'Sem leitura',
};

/** The counters at the top; each one filters the map and the list. */
export type GeoFilter = 'all' | 'online' | 'degraded' | 'offline' | 'unknown';

const filterOf = (s: DisplayState): GeoFilter => (s === 'expected-offline' ? 'offline' : s);

/** Worst first: the order of the list, and the colour of a group. */
const SEVERITY: DisplayState[] = ['offline', 'degraded', 'unknown', 'expected-offline', 'online'];

export function worstFirst(devices: Device[]): Device[] {
  const rank = (d: Device) => SEVERITY.indexOf(displayState(d));
  return [...devices].sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name, LOCALE, { numeric: true }));
}

export function geoCounts(devices: Device[]): Record<GeoFilter, number> {
  const n: Record<GeoFilter, number> = { all: devices.length, online: 0, degraded: 0, offline: 0, unknown: 0 };
  for (const d of devices) n[filterOf(displayState(d))] += 1;
  return n;
}

const plain = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

export function matches(d: Device, filter: GeoFilter, search: string): boolean {
  if (filter !== 'all' && filterOf(displayState(d)) !== filter) return false;
  const q = plain(search.trim());
  return !q || [d.name, d.ip_address, d.model, d.effective_location?.address, d.contact_name]
    .some((v) => v != null && plain(v).includes(q));
}

/** Where the device goes on the map: its own position, or its site's. */
export function positionOf(d: Device): { lat: number; lng: number } | null {
  const at = d.effective_location;
  if (at?.lat == null || at.lng == null) return null;
  const lat = Number(at.lat);
  const lng = Number(at.lng);
  return Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng } : null;
}

export interface GeoPin { id: number; name: string; type: string; state: DisplayState; lat: number; lng: number }

export function pinOf(d: Device): GeoPin | null {
  const at = positionOf(d);
  return at && { id: d.id, name: d.name, type: d.device_type, state: displayState(d), ...at };
}

export interface GeoCluster {
  pins: GeoPin[];
  lat: number;
  lng: number;
  /** All at one place: zooming in never parts them. */
  sameSpot: boolean;
}

/**
 * Pins closer than `radius` pixels are shown as one. `project` gives a pin's
 * place in pixels at the map's zoom.
 */
export function clusterPins(pins: GeoPin[], project: (p: GeoPin) => { x: number; y: number }, radius: number): GeoCluster[] {
  const found: { x: number; y: number; pins: GeoPin[] }[] = [];
  for (const p of pins) {
    const { x, y } = project(p);
    const near = found.find((c) => Math.hypot(c.x - x, c.y - y) < radius);
    if (near) near.pins.push(p);
    else found.push({ x, y, pins: [p] });
  }
  return found.map(({ pins: group }) => {
    const first = group[0]!;
    const sameSpot = group.every((p) => Math.abs(p.lat - first.lat) < 1e-5 && Math.abs(p.lng - first.lng) < 1e-5);
    const mean = (k: 'lat' | 'lng') => group.reduce((s, p) => s + p[k], 0) / group.length;
    return { pins: group, sameSpot, lat: sameSpot ? first.lat : mean('lat'), lng: sameSpot ? first.lng : mean('lng') };
  });
}

/** A ring split by how many devices are in each state, as a CSS background. */
export function ringGradient(pins: GeoPin[], colors: Record<DisplayState, string>): string {
  let at = 0;
  const stops = SEVERITY.flatMap((s) => {
    const n = pins.filter((p) => p.state === s).length;
    if (!n) return [];
    const from = at;
    at += (n / pins.length) * 360;
    return [`${colors[s]} ${from.toFixed(1)}deg ${at.toFixed(1)}deg`];
  });
  return `conic-gradient(${stops.join(', ')})`;
}

/** The newest CPU and memory reading, or null when there is none from the last 20 minutes. */
export function latestReading(
  points: { time: string; cpu_load?: number; memory_used?: number; memory_total?: number }[], now: number,
): { cpu: number | null; memory: number | null } | null {
  let last: (typeof points)[number] | null = null;
  for (const p of points) if (!last || Date.parse(p.time) > Date.parse(last.time)) last = p;
  if (!last || now - Date.parse(last.time) > 20 * 60_000) return null;
  return {
    cpu: last.cpu_load == null ? null : Math.round(last.cpu_load),
    memory: last.memory_total && last.memory_used != null ? Math.round((last.memory_used / last.memory_total) * 100) : null,
  };
}
