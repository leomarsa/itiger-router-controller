import type { HotspotUsage } from '../services/api';

/** "45 min", "3 h 20 min", "6 d 4 h": the two largest units, down to a minute. */
export function span(seconds: number): string {
  const minutes = Math.floor(Math.max(0, seconds) / 60);
  const [big, small, bigName, smallName] = minutes >= 1440
    ? [Math.floor(minutes / 1440), Math.floor((minutes % 1440) / 60), 'd', 'h'] : [Math.floor(minutes / 60), minutes % 60, 'h', 'min'];
  if (big === 0) return `${small} min`;
  return small ? `${big} ${bigName} ${small} ${smallName}` : `${big} ${bigName}`;
}

/** What is left of an access: `clock` runs even offline, `online` only while connected and within its deadline, `unused` hasn't started. */
export interface Left { seconds: number; how: 'clock' | 'online' | 'unused'; /** 0 to 1; null when the whole isn't known. */ share: number | null }

/** The time left, or null when it ended or has no limit on record. */
export function timeLeft(u: Pick<HotspotUsage, 'state' | 'ends_at' | 'left_seconds' | 'total_seconds'>, now = Date.now()): Left | null {
  if (u.state === 'ended') return null;
  const of = (seconds: number, how: Left['how']): Left =>
    ({ seconds, how, share: u.total_seconds ? Math.min(1, Math.max(0, seconds / u.total_seconds)) : null });
  const toEnd = u.ends_at ? Math.max(0, (new Date(u.ends_at).getTime() - now) / 1000) : null;
  if (u.left_seconds !== null && u.state !== 'unused') return of(Math.min(u.left_seconds, toEnd ?? Infinity), 'online');
  if (toEnd !== null) return of(toEnd, 'clock');
  return u.state === 'unused' && u.total_seconds ? of(u.total_seconds, 'unused') : null;
}
