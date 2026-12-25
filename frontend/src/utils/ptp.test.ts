import { describe, expect, it } from 'vitest';
import type { PtpEnd, PtpLink } from '../services/api';
import { chartRows, listLinks, signalLoss, stateOf } from './ptp';

const now = Date.parse('2026-12-25T12:00:00Z');
const end = (signal: number | null, over: Partial<PtpEnd> = {}, agoSec = 30): PtpEnd => ({
  mac: '02:00:00:00:00:0A', device_id: 1, name: 'Torre', status: 'online', model: null, radio: 'wlan1', usual: { signal: -60, rate: 200 }, other_site: false, can_align: true,
  reading: { at: new Date(now - agoSec * 1000).toISOString(), since: '', connected: signal !== null, signal_dbm: signal, snr_db: null, tx_ccq: null, rx_ccq: null,
    tx_rate_mbps: null, rx_rate_mbps: null, signal_quality: null, distance_m: null, package: 'wireless', mode: 'bridge' }, ...over });
const link = (over: Partial<PtpLink> = {}): PtpLink => ({
  id: 1, ssid: 'enlace', up: true, changed_at: null, first_seen_at: '', watched: true, outages_24h: 0, ap: end(-61), station: end(-62, { name: 'Fazenda São João' }), ...over });

describe('state of a link', () => {
  it('compares with its own usual signal', () => {
    expect(stateOf(link(), now)).toBe('up');
    expect(stateOf(link({ station: end(-70) }), now)).toBe('weak');
    expect(signalLoss(end(-70))).toBe(10);
    expect(signalLoss(end(-90, { usual: null }))).toBeNull();
  });
  it('down needs a reading of now; an end in another site is not one missing', () => {
    expect(stateOf(link({ up: false, ap: end(null) }), now)).toBe('down');
    expect(stateOf(link({ ap: end(-61, {}, 600), station: end(-61, {}, 600) }), now)).toBe('stale');
    expect(stateOf(link({ ap: end(-61, {}, 600), station: end(null, { other_site: true, reading: null }) }), now)).toBe('up');
  });
});

it('lists what needs attention first, and finds without accents', () => {
  const links = [link(), link({ id: 2, up: false, ap: end(null) }), link({ id: 3, station: end(-75) })];
  expect(listLinks(links, 'all', '', now).map((r) => r.link.id)).toEqual([2, 3, 1]);
  expect(listLinks(links, 'all', 'sao joao', now).map((r) => r.link.id)).toEqual([2, 1]);
  expect(listLinks(links, 'weak', '', now).map((r) => r.link.id)).toEqual([3]);
});

it('puts both ends of a moment in one row', () => {
  const p = { time: '2026-12-25T12:00:00Z', signal: -60, lowest_signal: -61, ccq: 90, tx_rate: 200 };
  expect(chartRows([{ ...p, side: 'ap' }, { ...p, side: 'station', signal: -63 }], 'signal')).toEqual([{ t: now, ap: -60, station: -63 }]);
});
