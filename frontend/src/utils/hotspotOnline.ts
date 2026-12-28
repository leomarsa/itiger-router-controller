import type { HotspotGuest, HotspotRouter, HotspotsOnline } from '../services/api';
import type { Device } from '../types';
import { shortDuration } from './vouchers';

/** Only what was marked for it in its registration, so a production router is never one click away. */
export const hotspotHosts = (devices: Device[]): Device[] =>
  devices.filter((d) => d.hotspot_enabled && (d.device_type === 'wireless_ap' || d.device_type === 'router'));

export interface OnlineFilter { text: string; router: number | null }

const plain = (s: string): string => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/** The guests a search shows, newest first, each with their router. */
export function findGuests(data: HotspotsOnline, { text, router }: OnlineFilter): { guest: HotspotGuest; router: HotspotRouter }[] {
  const routers = new Map(data.routers.map((r) => [r.id, r]));
  const words = plain(text).split(/\s+/).filter(Boolean);
  return data.guests
    .flatMap((guest) => { const r = routers.get(guest.device_id); return r ? [{ guest, router: r }] : []; })
    .filter((g) => router === null || g.router.id === router)
    .filter(({ guest: g, router: r }) => {
      const all = plain(`${g.user} ${g.ip} ${g.mac} ${r.name} ${r.site_name ?? ''}`);
      return words.every((w) => all.includes(w));
    })
    .sort((a, b) => b.guest.since.localeCompare(a.guest.since));
}

/** Time between now and `at`, before or after, in whole minutes. */
export function timeTo(at: string, now = Date.now()): string {
  const minutes = Math.max(1, Math.round(Math.abs(new Date(at).getTime() - now) / 60_000));
  if (minutes < 2 * 1440) return shortDuration(minutes * 60);
  return shortDuration(Math.round(minutes / 1440) * 86_400);
}

/** How full a router is against its licence, 0 to 1; 0 with no limit. */
export const fullness = (guests: number, max: number | null): number => (max ? Math.min(1, guests / max) : 0);

/** The router's name typed by hand, whatever the case: a phone's keyboard picks its own. */
export const sameName = (typed: string, name: string): boolean => typed.trim() !== '' && typed.trim().toLowerCase() === name.trim().toLowerCase();
