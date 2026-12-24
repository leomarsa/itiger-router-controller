import { describe, expect, it } from 'vitest';
import type { Device } from '../types';
import { clusterPins, geoCounts, latestReading, matches, pinOf, positionOf, ringGradient, worstFirst, type GeoPin } from './geoPanel';

const dev = (id: number, over: Partial<Device> = {}): Device => ({
  id, name: `R${id}`, ip_address: `10.0.0.${id}`, api_port: 8728, api_username: 'x', device_type: 'router', status: 'online',
  created_at: '', effective_location: { address: null, lat: -15.6, lng: -56.1, source: 'device' }, ...over,
});
const pin = (id: number, lat: number, lng: number, state: GeoPin['state'] = 'online'): GeoPin => ({ id, name: `R${id}`, type: 'router', state, lat, lng });

describe('GEO panel', () => {
  it('counts an expected outage as offline and a health problem apart', () => {
    const list = [dev(1), dev(2, { health_status: 'degraded' }), dev(3, { status: 'offline' }), dev(4, { status: 'offline', intermittent: true }), dev(5, { status: 'unknown' })];
    expect(geoCounts(list)).toEqual({ all: 5, online: 1, degraded: 1, offline: 2, unknown: 1 });
    expect(worstFirst(list).map((d) => d.id)).toEqual([3, 2, 5, 4, 1]);
  });

  it('searches without minding accents or case', () => {
    const d = dev(1, { name: 'Torre São José' });
    expect(matches(d, 'all', 'sao jose')).toBe(true);
    expect(matches(d, 'all', '10.0.0.1')).toBe(true);
    expect(matches(d, 'offline', 'sao')).toBe(false);
    expect(matches(d, 'all', 'outra')).toBe(false);
  });

  it('places only devices with a whole, possible position', () => {
    expect(positionOf(dev(1))).toEqual({ lat: -15.6, lng: -56.1 });
    expect(positionOf(dev(1, { effective_location: null }))).toBeNull();
    expect(pinOf(dev(1, { effective_location: { address: 'x', lat: null, lng: null, source: 'site' } }))).toBeNull();
    expect(positionOf(dev(1, { effective_location: { address: null, lat: -1560, lng: 0, source: 'device' } }))).toBeNull();
    expect(positionOf(dev(1, { effective_location: { address: null, lat: 0, lng: 0, source: 'device' } }))).toEqual({ lat: 0, lng: 0 });
  });

  it('joins pins that would overlap and knows when zooming cannot part them', () => {
    const project = (p: GeoPin) => ({ x: p.lng * 10, y: p.lat * 10 });
    const out = clusterPins([pin(1, 0, 0), pin(2, 0, 2), pin(3, 0, 40), pin(4, 0, 40)], project, 30);
    expect(out.map((c) => c.pins.map((p) => p.id))).toEqual([[1, 2], [3, 4]]);
    expect(out.map((c) => c.sameSpot)).toEqual([false, true]);
    expect(out[0]!.lng).toBe(1);
  });

  it('splits the ring by state, worst first', () => {
    const colors = { online: 'g', degraded: 'a', offline: 'r', 'expected-offline': 'x', unknown: 'u' };
    expect(ringGradient([pin(1, 0, 0), pin(2, 0, 0), pin(3, 0, 0), pin(4, 0, 0, 'offline')], colors))
      .toBe('conic-gradient(r 0.0deg 90.0deg, g 90.0deg 360.0deg)');
  });

  it('shows the newest reading, and none once it is old', () => {
    const now = Date.parse('2026-12-24T12:00:00Z');
    const pts = [{ time: '2026-12-24T11:55:00Z', cpu_load: 12.4, memory_used: 1, memory_total: 4 }, { time: '2026-12-24T11:50:00Z', cpu_load: 90 }];
    expect(latestReading(pts, now)).toEqual({ cpu: 12, memory: 25 });
    expect(latestReading(pts, now + 3_600_000)).toBeNull();
    expect(latestReading([], now)).toBeNull();
  });
});
