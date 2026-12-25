import { describe, expect, it } from 'vitest';
import type { PtpEnd, PtpLink } from '../services/api';
import { chartRows, dropsWithin, gaugeOf, healthFacts, listLinks, rateParts, rateTicks, signalLevel, signalLoss, stateOf } from './ptp';

const now = Date.parse('2026-12-25T12:00:00Z');
const end = (signal: number | null, over: Partial<PtpEnd> = {}, agoSec = 30): PtpEnd => ({
  mac: '02:00:00:00:00:0A', device_id: 1, name: 'Torre', status: 'online', model: null, radio: 'wlan1', usual: { signal: -60, rate: 200 }, other_site: false, can_align: true,
  reading: { at: new Date(now - agoSec * 1000).toISOString(), since: '', connected: signal !== null, signal_dbm: signal, snr_db: null, tx_ccq: null, rx_ccq: null,
    tx_rate_mbps: null, rx_rate_mbps: null, signal_quality: null, distance_m: null, package: 'wireless', mode: 'bridge' }, ...over });
const link = (over: Partial<PtpLink> = {}): PtpLink => ({
  id: 1, nickname: null, ssid: 'enlace', up: true, changed_at: null, first_seen_at: '', watched: true, outages_24h: 0, ap: end(-61), station: end(-62, { name: 'Fazenda São João' }), ...over });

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
  expect(listLinks([link({ nickname: 'Poço Fundo' }), link({ id: 2 })], 'all', 'poco', now).map((r) => r.link.id)).toEqual([1]);
  expect(listLinks(links, 'weak', '', now).map((r) => r.link.id)).toEqual([3]);
});

it('puts both ends of a moment in one row', () => {
  const p = { time: '2026-12-25T12:00:00Z', signal: -60, lowest_signal: -61, ccq: 90, tx_rate: 200 };
  expect(chartRows([{ ...p, side: 'ap' }, { ...p, side: 'station', signal: -63 }], 'signal')).toEqual([{ t: now, ap: -60, station: -63 }]);
});

it('breaks the lines where the link was down, and cuts a drop at the edges of the chart', () => {
  const at = (min: number) => new Date(now + min * 60_000).toISOString();
  const p = { side: 'ap' as const, signal: -60, lowest_signal: -61, ccq: 90, tx_rate: 200 };
  const points = [{ ...p, time: at(0) }, { ...p, time: at(60) }];
  const down = dropsWithin(points, [{ started_at: at(70), ended_at: null }, { started_at: at(20), ended_at: at(40) }, { started_at: at(-30), ended_at: at(-10) }], now + 80 * 60_000);
  expect(down.map((d) => [(d.from - now) / 60_000, (d.to - now) / 60_000])).toEqual([[20, 40], [70, 80]]);
  expect(chartRows(points, 'signal', down).map((r) => r.ap)).toEqual([-60, null, -60, null]);
});

it('writes both rates with one unit when they share it', () => {
  expect(rateParts(650, 650)).toEqual({ ap: '650', station: '650', unit: 'Mbps' });
  expect(rateParts(2300, 650)).toEqual({ ap: '2,3 Gbps', station: '650 Mbps', unit: '' });
  expect(rateParts(2300, null)).toEqual({ ap: '2,3', station: '—', unit: 'Gbps' });
});

it('fills the ring with the best an end tells about how it receives', () => {
  const reading = end(-65).reading!;
  expect(gaugeOf(end(-65, { reading: { ...reading, rx_ccq: 90, signal_quality: 80 } }))).toMatchObject({ of: 'rx_ccq', value: '90%' });
  expect(gaugeOf(end(-65, { reading: { ...reading, signal_quality: 80 } }))).toMatchObject({ of: 'signal_quality', level: 80 });
  expect(gaugeOf(end(-65))).toMatchObject({ of: 'signal', level: 50 });
  expect(gaugeOf(end(null))).toBeNull();
  expect([signalLevel(-100), signalLevel(-20)]).toEqual([0, 100]);
});

it('spaces the marks of a rate axis evenly around a rate that stays still', () => {
  const rows = (...n: number[]) => n.map((ap, t) => ({ t, ap, station: null }));
  expect(rateTicks(rows(650, 650))).toEqual([575, 600, 625, 650, 675, 700]);
  expect(rateTicks(rows(2300))).toEqual([2000, 2100, 2200, 2300, 2400, 2500]);
  expect(rateTicks([])).toEqual([]);
});

it('shows what a radio tells about itself, and marks what is high', () => {
  const read = { status: 'online', ros_version: null, firmware_version: null, boot_at: new Date(Date.now() - 100 * 3_600_000).toISOString(), read_at: null, cpu: 7, memory_used: 90,
    memory_total: 100, temperatures: [{ sensor: 'temperature', value: 41 }], temperature_limit: 85, has_sensor: true, voltage: 24.13 };
  expect(healthFacts(read).map((f) => [f.name, f.value, f.high])).toEqual([
    ['CPU', '7%', false], ['Memória', '90%', true], ['Temperatura', '41 °C', false], ['Tensão', '24,1 V', false], ['Ligado há', '4 d 4 h', false]]);
  expect(healthFacts({ ...read, temperatures: [{ sensor: 'temperature', value: 78 }] })[2]).toMatchObject({ high: true });
  // Switched off or not read: nothing stands in for a number.
  expect(healthFacts({ ...read, status: 'offline', cpu: null, memory_used: null, temperatures: [], voltage: null })).toEqual([]);
});
