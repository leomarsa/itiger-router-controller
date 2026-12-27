/** How a hotspot voucher is described and printed. */
import type { HotspotUser } from '../services/api';
import { rosDurationSeconds } from './rosDuration';

/** What one printed card says besides the code. */
export interface VoucherCard { code: string; limit: string; data: string }

/** "90 min", "24 h", "7 d": whole units only, the largest that fits. */
export function shortDuration(seconds: number): string {
  if (seconds % 86_400 === 0) return `${seconds / 86_400} d`;
  if (seconds % 3_600 === 0) return `${seconds / 3_600} h`;
  if (seconds < 60) return `${seconds} s`;
  const h = Math.floor(seconds / 3_600);
  const min = Math.round((seconds % 3_600) / 60);
  return h ? `${h} h ${min} min` : `${min} min`;
}

export function dataLabel(bytes: number): string {
  const mb = bytes / 1024 ** 2;
  return mb >= 1024 ? `${Number((mb / 1024).toFixed(2))} GB` : `${Number(mb.toFixed(2))} MB`;
}

/** The voucher's own limit, never the form's. */
export function limitLabel(v: HotspotUser, formatDateTime: (at: string) => string): string {
  if (v.voucher_mode === 'until' && v.voucher_expires_at) return `Valid until ${formatDateTime(v.voucher_expires_at)}`;
  if (v.voucher_online_seconds && v.voucher_seconds) return `${shortDuration(v.voucher_online_seconds)} online, within ${shortDuration(v.voucher_seconds)} of the first login`;
  if (v.voucher_mode === 'first_login' && v.voucher_seconds) return `${shortDuration(v.voucher_seconds)} from the first login`;
  const online = rosDurationSeconds(v['limit-uptime']);
  return online ? `${shortDuration(online)} online` : 'No time limit';
}

export type VoucherState = 'unused' | 'used' | 'over';

export function voucherState(v: HotspotUser): VoucherState {
  if (v.voucher_expired || v['disabled'] === 'true') return 'over';
  const used = rosDurationSeconds(v['uptime']) ?? 0;
  const limit = rosDurationSeconds(v['limit-uptime']);
  if (limit && used >= limit) return 'over';
  const cap = Number(v['limit-bytes-total'] ?? 0);
  if (cap && Number(v['bytes-in'] ?? 0) + Number(v['bytes-out'] ?? 0) >= cap) return 'over';
  // The deadline is running: the first login was seen even if the time counted online is still zero.
  return used > 0 || (v.voucher_mode === 'first_login' && !!v.voucher_expires_at) ? 'used' : 'unused';
}

/** Cards for the vouchers still worth handing out. */
export const cardsFor = (vouchers: HotspotUser[], formatDateTime: (at: string) => string): VoucherCard[] => vouchers
  .filter((v) => voucherState(v) === 'unused')
  .map((v) => ({
    code: v['name'], limit: limitLabel(v, formatDateTime), data: Number(v['limit-bytes-total'] ?? 0) ? dataLabel(Number(v['limit-bytes-total'])) : '',
  }));

/** How many addresses a DHCP range such as 10.5.50.10-10.5.50.254 holds; null when it isn't one. */
export function poolSize(range: string): number | null {
  const ips = range.trim().split('-').map((ip) => {
    const p = ip.trim().split('.').map(Number);
    return p.length === 4 && p.every((n) => Number.isInteger(n) && n >= 0 && n <= 255) ? p.reduce((a, n) => a * 256 + n, 0) : NaN;
  });
  const size = ips.length === 2 ? ips[1] - ips[0] + 1 : NaN;
  return size > 0 ? size : null;
}
