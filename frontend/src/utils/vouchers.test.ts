import { describe, expect, it } from 'vitest';
import type { HotspotUser } from '../services/api';
import { cardsFor, dataLabel, limitLabel, poolSize, shortDuration, voucherState } from './vouchers';

const v = (over: object) => ({ name: 'ABCD-2345', ...over }) as unknown as HotspotUser;
const when = (at: string) => `<${at}>`;

describe('vouchers', () => {
  it('names a duration and an amount of data', () => {
    expect([86_400, 5_400, 7_200, 1_800, 20].map(shortDuration)).toEqual(['1 d', '1 h 30 min', '2 h', '30 min', '20 s']);
    expect([524_288, 2 * 1024 ** 3].map(dataLabel)).toEqual(['0.5 MB', '2 GB']);
  });
  it("prints each voucher's own limit", () => {
    expect(limitLabel(v({ 'limit-uptime': '1d' }), when)).toBe('1 d online');
    expect(limitLabel(v({}), when)).toBe('No time limit');
    expect(limitLabel(v({ voucher_mode: 'first_login', voucher_seconds: 86_400, 'limit-uptime': '1d' }), when)).toBe('1 d from the first login');
    expect(limitLabel(v({ voucher_mode: 'first_login', voucher_seconds: 86_400, voucher_online_seconds: 3600 }), when)).toBe('1 h online, within 1 d of the first login');
    expect(limitLabel(v({ voucher_mode: 'until', voucher_expires_at: 'x', 'limit-uptime': '3h' }), when)).toBe('Valid until <x>');
  });
  it('tells unused, used and ended ones apart', () => {
    expect(voucherState(v({ uptime: '0s' }))).toBe('unused');
    expect(voucherState(v({ uptime: '5m', 'limit-uptime': '1h' }))).toBe('used');
    expect(voucherState(v({ uptime: '1h', 'limit-uptime': '1h' }))).toBe('over');
    expect(voucherState(v({ 'limit-bytes-total': '100', 'bytes-in': '60', 'bytes-out': '40' }))).toBe('over');
    expect(voucherState(v({ voucher_expired: true }))).toBe('over');
    expect(voucherState(v({ voucher_mode: 'first_login', voucher_expires_at: 'x' }))).toBe('used');
    expect(voucherState(v({ voucher_mode: 'until', voucher_expires_at: 'x' }))).toBe('unused');
  });
  it('prints only those nobody used', () => {
    expect(cardsFor([v({ 'limit-bytes-total': '1048576' }), v({ uptime: '1m' })], when)).toEqual([{ code: 'ABCD-2345', limit: 'No time limit', data: '1 MB' }]);
  });
  it('counts the addresses of a range', () => {
    expect(poolSize('10.5.50.10-10.5.50.254')).toBe(245);
    expect([poolSize('10.5.50.9-10.5.50.1'), poolSize('x')]).toEqual([null, null]);
  });
});
