import { describe, expect, it } from 'vitest';
import type { HotspotGuest, HotspotRouter } from '../services/api';
import { findGuests, fullness, sameName, timeTo } from './hotspotOnline';

const router = (id: number, name: string, site_name: string | null = null): HotspotRouter =>
  ({ id, name, site_id: null, site_name, state: 'online', servers: [], max_active: 200, can_write: true, is_admin: true });
const guest = (device_id: number, user: string, since: string): HotspotGuest => ({
  device_id, id: '*1', user, kind: 'voucher', ip: `10.50.0.${device_id}`, mac: 'AA:BB:CC:00:00:01', server: 's', since, ends_at: null, downloaded: 0, uploaded: 0, registration_id: null,
});
const data = {
  routers: [router(1, 'Praça', 'Centro'), router(2, 'Pousada')],
  guests: [guest(1, 'ABCD-2345', '2026-01-01T10:00:00Z'), guest(2, 'EFGH-2345', '2026-01-01T11:00:00Z'), guest(9, 'XXXX-2345', '2026-01-01T12:00:00Z')],
};
const users = (text: string, only: number | null = null) => findGuests(data, { text, router: only }).map((g) => g.guest.user);

describe('hotspot guests online', () => {
  it('finds a guest by code, address or router, newest first', () => {
    expect(users('')).toEqual(['EFGH-2345', 'ABCD-2345']);
    expect(users('praca')).toEqual(['ABCD-2345']);
    expect(users('2345 centro')).toEqual(['ABCD-2345']);
    expect(users('10.50.0.2')).toEqual(['EFGH-2345']);
    expect(users('', 1)).toEqual(['ABCD-2345']);
    expect(users('pousada', 1)).toEqual([]);
  });

  it('says how long in whole minutes, and days when long', () => {
    const now = Date.parse('2026-01-03T00:00:00Z');
    expect(timeTo('2026-01-02T23:59:50Z', now)).toBe('1 min');
    expect(timeTo('2026-01-02T22:15:00Z', now)).toBe('1 h 45 min');
    expect(timeTo('2026-01-03T20:00:00Z', now)).toBe('20 h');
    expect(timeTo('2025-12-29T23:00:00Z', now)).toBe('4 d');
  });

  it('accepts only the name of the router, in any case', () => {
    expect([sameName(' rb-core ', 'RB-CORE'), sameName('rb-cor', 'RB-CORE'), sameName(' ', ' ')]).toEqual([true, false, false]);
  });

  it('measures how full a router is', () => {
    expect([fullness(100, 200), fullness(300, 200), fullness(5, null)]).toEqual([0.5, 1, 0]);
  });
});
