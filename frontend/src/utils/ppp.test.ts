import { describe, expect, it } from 'vitest';
import type { PppClient, PppHealth } from '../services/api';
import { bitRate, filterClients, heatLevel, isStale, lasted, mainTemperature, pageOf, routerTime, sortClients, stateOf, temperatureSeries, volume } from './ppp';

const client = (over: Partial<PppClient>): PppClient => ({
  name: 'joao', user_service: 'l2tp', profile: null, remote_address: null, comment: null, disabled: false, registered: true, watched: false,
  offline_since: null, last_caller_id: null, last_logged_out: null, last_disconnect_reason: null, session_id: null, service: null, caller_id: null,
  address: null, interface: null, radius: null, started_at: null, upload_bytes: null, download_bytes: null, upload_bps: null, download_bps: null, ...over,
});

describe('numbers in Portuguese', () => {
  it('writes speeds, volumes and durations', () => {
    expect([bitRate(0), bitRate(950), bitRate(12_400_000), bitRate(150e6)]).toEqual(['0 bps', '950 bps', '12,4 Mbps', '150 Mbps']);
    expect([volume(1536), volume(5 * 1024 ** 3)]).toEqual(['1,5 KB', '5,0 GB']);
    expect([lasted(20_000), lasted(12 * 60_000), lasted(3_600_000), lasted(100 * 3_600_000)]).toEqual(['menos de 1 min', '12 min', '1 h', '4 d 4 h']);
  });
  it("reads the router's dates, RouterOS 7 and 6", () => {
    expect(routerTime('2026-12-24 18:03:10')).toBe('24/12/2026 18:03');
    expect(routerTime('dec/24/2026 18:03:10')).toBe('24/12/2026 18:03');
    expect(routerTime(null)).toBeNull();
  });
});

describe("the router's health", () => {
  const health = (...t: [string, number][]) => ({ temperatures: t.map(([sensor, value]) => ({ sensor, value })) }) as PppHealth;
  it('says when a temperature is high', () => {
    expect([heatLevel(74, 85), heatLevel(75, 85), heatLevel(85, 85)]).toEqual(['ok', 'high', 'critical']);
  });
  it('shows the processor first, then the hottest sensor, and nothing without a sensor', () => {
    expect(mainTemperature(health(['switch_temperature', 60], ['cpu_temperature', 51]))).toEqual({ value: 51, sensors: 'CPU 51 °C, Switch 60 °C' });
    expect(mainTemperature(health(['temperature', 38]))).toEqual({ value: 38, sensors: 'Placa' });
    expect(mainTemperature(health())).toBeNull();
  });
  it('follows that same sensor over time', () => {
    const at = (time: string, sensors: Record<string, number>) => ({ time, sensors });
    expect(temperatureSeries([at('a', { switch_temperature: 60, cpu_temperature: 50 }), at('b', { switch_temperature: 61 })]))
      .toEqual({ sensor: 'CPU', points: [{ time: 'a', value: 50 }] });
    expect(temperatureSeries([at('a', { temperature: 38 }), at('b', { temperature: 40 })]))
      .toEqual({ sensor: 'Placa', points: [{ time: 'a', value: 38 }, { time: 'b', value: 40 }] });
    expect(temperatureSeries([])).toBeNull();
  });
});

describe('pages', () => {
  const rows = Array.from({ length: 45 }, (_, i) => i + 1);
  it('cuts the list, and stays inside it when it gets shorter', () => {
    expect(pageOf(rows, 1, 20)).toMatchObject({ page: 1, pages: 3, from: 1, to: 20 });
    expect(pageOf(rows, 3, 20)).toMatchObject({ rows: [41, 42, 43, 44, 45], from: 41, to: 45 });
    expect(pageOf(rows.slice(0, 21), 3, 20)).toMatchObject({ page: 2, pages: 2, rows: [21] });
    expect(pageOf([], 1, 20)).toEqual({ rows: [], page: 1, pages: 1, from: 0, to: 0 });
  });
});

describe('the client list', () => {
  const list = [
    client({ name: 'ana', comment: 'Ana Conceição', session_id: 1, service: 'l2tp', address: '10.9.0.10', download_bps: 5 }),
    client({ name: 'bia', disabled: true, watched: true }),
    client({ name: 'caio', session_id: 2, service: 'pppoe', address: '10.9.0.9', download_bps: 9 }),
    client({ name: 'davi' }),
  ];
  const names = (l: PppClient[]) => l.map((c) => c.name).join(' ');
  const all = { state: 'all', service: '', search: '' } as const;

  it('knows each state, and that a session outlives being switched off', () => {
    expect(list.map(stateOf)).toEqual(['online', 'disabled', 'online', 'offline']);
    expect(stateOf(client({ disabled: true, session_id: 3 }))).toBe('online');
  });
  it('filters by state, service and text without accents', () => {
    expect(names(filterClients(list, { ...all, state: 'offline' }))).toBe('davi');
    expect(names(filterClients(list, { ...all, state: 'watched' }))).toBe('bia');
    expect(names(filterClients(list, { ...all, service: 'pppoe' }))).toBe('caio');
    expect(names(filterClients(list, { ...all, search: 'conceicao' }))).toBe('ana');
  });
  it('sorts by address as numbers, with whoever has none last either way', () => {
    expect(names(sortClients(list, 'address', 'asc'))).toBe('caio ana bia davi');
    expect(names(sortClients(list, 'address', 'desc'))).toBe('ana caio bia davi');
    expect(names(sortClients(list, 'client', 'asc'))).toBe('ana caio davi bia');
  });
});

describe('an old reading', () => {
  it('is said to be old', () => {
    const now = Date.parse('2026-12-24T18:00:00Z');
    expect(isStale({ device_status: 'online', sessions_read_at: '2026-12-24T17:59:30Z' }, now)).toBe(false);
    expect(isStale({ device_status: 'online', sessions_read_at: '2026-12-24T17:50:00Z' }, now)).toBe(true);
    expect(isStale({ device_status: 'offline', sessions_read_at: '2026-12-24T17:59:30Z' }, now)).toBe(true);
    expect(isStale({ device_status: 'online', sessions_read_at: null }, now)).toBe(true);
  });
});
