/**
 * PPP concentrators against a real database: storing polls, and the alerts.
 * Runs when PG_E2E_URL names a test database; skipped otherwise.
 */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { Client } from 'pg';
import express from 'express';
import type { AddressInfo } from 'net';
import { serversFrom, usersFrom } from '../../utils/ppp';

jest.mock('../../middleware/auth', () => ({
  ...jest.requireActual('../../middleware/auth'),
  requireAuth: (_q: unknown, _s: unknown, next: () => void) => next(),
  requireWrite: (_q: unknown, _s: unknown, next: () => void) => next(),
}));

const vitals = jest.fn();
const vitalsHistory = jest.fn();
jest.mock('../latestMetrics', () => ({ ...jest.requireActual('../latestMetrics'), deviceVitals: (id: number) => vitals(id),
  deviceVitalsHistory: (...a: unknown[]) => vitalsHistory(...a) }));

const PG = process.env.PG_E2E_URL;
const suite = PG ? describe : describe.skip;
jest.setTimeout(120_000);

suite('PPP concentrators', () => {
  /* eslint-disable @typescript-eslint/no-require-imports */
  let db: typeof import('../../config/database');
  let store: typeof import('../pppStore');
  let alerts: typeof import('../pppAlerts');
  let dispatch: jest.SpyInstance;
  let device: number;
  let base: string;
  let close: () => void;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mtm-e2e-ppp-'));

  const at = (sec: number) => new Date(Date.now() - sec * 1000);
  const session = (name: string, uptime: string, id = name) => ({
    '.id': `*${id}`, name, service: 'l2tp', 'caller-id': '203.0.113.7', address: '10.9.0.2', uptime, 'session-id': `0x${id}` });
  const iface = (name: string, rx: number, tx: number) => ({ name: `<l2tp-${name}>`, 'rx-byte': String(rx), 'tx-byte': String(tx) });
  const secrets = (...names: string[]) => usersFrom(names.map((name) => ({ name, service: 'l2tp', disabled: 'false', comment: `Cliente ${name}` })), []);
  const servers = serversFrom([[], [{ enabled: 'true' }], [], [], []]);
  const get = async (url: string) => (await fetch(`${base}${url}`)).json() as Promise<never>;
  const user = async (name: string) => (await db.query(`SELECT * FROM ppp_users WHERE device_id = $1 AND name = $2`, [device, name]))[0] as Record<string, unknown>;

  beforeAll(async () => {
    const url = new URL(PG!);
    if (!/e2e|test/i.test(url.pathname)) throw new Error('PG_E2E_URL must name a test database');
    const admin = new Client({ connectionString: PG });
    await admin.connect();
    await admin.query(`DROP DATABASE IF EXISTS mtm_e2e_ppp WITH (FORCE)`);
    await admin.query(`CREATE DATABASE mtm_e2e_ppp`);
    await admin.end();
    url.pathname = '/mtm_e2e_ppp';
    process.env.DATABASE_URL = url.toString();
    process.env.SECRETS_DIR = dir;
    jest.resetModules();
    require('../../utils/secrets').initSecrets();
    db = require('../../config/database');
    const { runMigrations } = require('../../db/migrate');
    await runMigrations();
    await runMigrations(); // an update runs them again
    store = require('../pppStore');
    alerts = require('../pppAlerts');
    dispatch = jest.spyOn(require('../AlertService').alertService, 'dispatch').mockResolvedValue(undefined);
    await require('../../routes/alerts').ensureDefaultRules();
    const app = express();
    app.use(express.json());
    app.use('/ppp/metrics', require('../../routes/metrics').default);
    app.use('/ppp', require('../../routes/ppp').default);
    await new Promise<void>((resolve) => {
      const s = app.listen(0, () => { base = `http://127.0.0.1:${(s.address() as AddressInfo).port}/ppp`; close = () => s.close(); resolve(); });
    });
  });
  afterAll(async () => {
    close?.();
    await db?.pool.end();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  beforeEach(async () => {
    dispatch.mockClear();
    await db.query(`DELETE FROM devices`);
    device = (await db.query<{ id: number }>(
      `INSERT INTO devices (name, ip_address, api_username, api_password_encrypted, status, site_id)
       VALUES ('concentrador', '198.51.100.1', 'x', 'x', 'online', (SELECT id FROM sites LIMIT 1)) RETURNING id`))[0]!.id;
  });

  it('follows a client from connecting to leaving', async () => {
    const t0 = at(60);
    await store.storePppUsers(device, servers, secrets('joao', 'maria'));
    await store.storePppSessions(device, [session('joao', '10m')], [iface('joao', 100, 1000)], t0);
    await store.storePppSessions(device, [session('joao', '10m30s')], [iface('joao', 3850, 38_500)], new Date(t0.getTime() + 30_000));
    const users = await get(`/${device}/users`) as Record<string, unknown>[];
    expect(users).toEqual([
      expect.objectContaining({ name: 'joao', comment: 'Cliente joao', service: 'l2tp', download_bps: 10_000, upload_bps: 1000, download_bytes: 38_500, offline_since: null }),
      expect.objectContaining({ name: 'maria', session_id: null, download_bps: null }),
    ]);
    expect(await get('/')).toEqual([expect.objectContaining({ device_id: device, registered: 2, online: 1, offline: 1, disabled: 0, download_bps: 10_000, drops_24h: 0, peak_24h: 1 })]);

    await store.storePppSessions(device, [], [], at(0));
    expect((await user('joao')).offline_since).not.toBeNull();
    expect(await get(`/${device}/sessions?name=joao`)).toEqual([expect.objectContaining({ name: 'joao', download_bytes: 38_500, comment: 'Cliente joao' })]);
    expect(await get(`/${device}/sessions?name=maria`)).toEqual([]);
    expect((await get(`/${device}/history?range=1h`) as unknown[]).length).toBeGreaterThan(0);
    expect((await fetch(`${base}/${device}/history?range=2y`)).status).toBe(400);
  });

  it("reports the router's own health, with or without a temperature sensor", async () => {
    const read = { cpu: 12, memory_used: 1, memory_total: 4, read_at: at(5).toISOString(), temperatures: [] as unknown[] };
    vitals.mockResolvedValue(read);
    await db.query(`UPDATE devices SET health_checked_at = NULL, boot_at = NOW() - INTERVAL '3 days' WHERE id = $1`, [device]);
    expect(await get(`/${device}/health`)).toEqual(expect.objectContaining({ cpu: 12, has_sensor: null, temperature_limit: 85, boot_at: expect.any(String) }));
    await db.query(`UPDATE devices SET health_checked_at = NOW() WHERE id = $1`, [device]);
    expect(await get(`/${device}/health`)).toEqual(expect.objectContaining({ has_sensor: false }));
    vitals.mockResolvedValue({ ...read, temperatures: [{ sensor: 'cpu_temperature', value: 51 }] });
    expect(await get(`/${device}/health`)).toEqual(expect.objectContaining({ has_sensor: true }));
    const past = { resources: [{ time: at(60).toISOString(), cpu: 12, cpu_peak: 40, memory_used: 1, memory_total: 4 }], temperatures: [] };
    vitalsHistory.mockResolvedValue(past);
    const vitalsUrl = `${base}/metrics/device/${device}/vitals`;
    const over = async (range: string) => (await fetch(`${vitalsUrl}?range=${range}`)).json();
    expect(await over('7d')).toEqual({ ...past, has_sensor: false });
    expect(vitalsHistory).toHaveBeenLastCalledWith(device, 168, 3600);
    expect((await fetch(`${vitalsUrl}?range=2y`)).status).toBe(400);
    vitalsHistory.mockRejectedValue(new Error('down'));
    expect((await fetch(vitalsUrl)).status).toBe(503);
    vitals.mockRejectedValue(new Error('down'));
    expect((await fetch(`${base}/${device}/health`)).status).toBe(503);
  });

  it('keeps one session through many polls, and one sample a minute', async () => {
    await store.storePppUsers(device, servers, secrets('joao'));
    const t = new Date('2026-12-24T10:00:05Z').getTime();
    for (let i = 0; i < 4; i++) await store.storePppSessions(device, [session('joao', `${600 + i * 10}`)], [iface('joao', i, i)], new Date(t + i * 10_000));
    expect(await db.query(`SELECT 1 FROM ppp_sessions WHERE device_id = $1`, [device])).toHaveLength(1);
    expect(await db.query(`SELECT 1 FROM ppp_samples WHERE device_id = $1`, [device])).toHaveLength(1);
  });

  it('lists someone connected who is not registered, and drops a user removed from the router', async () => {
    await store.storePppUsers(device, servers, secrets('joao', 'velho'));
    await store.storePppSessions(device, [session('radius1', '5m')], [], at(0));
    await store.storePppUsers(device, servers, secrets('joao'));
    expect((await get(`/${device}/users`) as { name: string; registered: boolean }[]).map((u) => [u.name, u.registered])).toEqual([['joao', true], ['radius1', false]]);
    // Removed from the router while still connected: it is on the list until it leaves.
    await store.storePppSessions(device, [session('joao', '5m')], [], at(0));
    await store.storePppUsers(device, servers, secrets('outro'));
    expect((await get(`/${device}/users`) as { name: string; registered: boolean }[]).map((u) => [u.name, u.registered])).toContainEqual(['joao', false]);
  });

  it('tells when many leave at once, and not when a few do', async () => {
    const names = Array.from({ length: 10 }, (_, i) => `c${i}`);
    await store.storePppUsers(device, servers, secrets(...names));
    await store.storePppSessions(device, names.map((n) => session(n, '1h')), [], at(120));
    await store.storePppSessions(device, names.slice(1).map((n) => session(n, '1h1m')), [], at(60));
    await alerts.checkPpp();
    expect(dispatch).not.toHaveBeenCalled();
    await store.storePppSessions(device, names.slice(6).map((n) => session(n, '1h2m')), [], at(0));
    await alerts.checkPpp();
    expect(dispatch).toHaveBeenCalledWith('ppp_mass_drop',
      '6 of 10 PPP clients on concentrador disconnected within 10 minutes (60%). 4 still connected.', { deviceId: device, deviceName: 'concentrador' });
  });

  it('tells once when a watched client leaves, and when it is back; not when it was turned off', async () => {
    await store.storePppUsers(device, servers, secrets('joao', 'maria'));
    const put = (name: string) => fetch(`${base}/${device}/watch`, {
      method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name, watched: true }) });
    expect((await put('joao')).status).toBe(200);
    expect((await put('maria')).status).toBe(200);
    expect((await put('ninguem')).status).toBe(404);
    await store.storePppSessions(device, [session('joao', '1h'), session('maria', '1h')], [], at(400));
    await store.storePppSessions(device, [], [], at(300));
    await store.storePppSessions(device, [], [], at(0));
    // The slow poll: maria was turned off by whoever does the billing, and both keep their mark.
    await store.storePppUsers(device, servers, [...secrets('joao'), { ...secrets('maria')[0]!, disabled: true }]);
    await alerts.checkPpp();
    await alerts.checkPpp();
    expect(dispatch.mock.calls.map((c) => c[1])).toEqual(['PPP client joao (Cliente joao) on concentrador has been disconnected for 5 min.']);
    dispatch.mockClear();
    await store.storePppSessions(device, [session('joao', '5s', 'n2')], [], at(0));
    await alerts.checkPpp();
    await alerts.checkPpp();
    expect(dispatch.mock.calls.map((c) => c[1])).toEqual(['PPP client joao (Cliente joao) on concentrador is connected again.']);
  });

  it('says nothing from an old reading', async () => {
    await store.storePppUsers(device, servers, secrets('a', 'b', 'c', 'd'));
    await store.storePppSessions(device, ['a', 'b', 'c', 'd'].map((n) => session(n, '1h')), [], at(700));
    await store.storePppSessions(device, [], [], at(600));
    await alerts.checkPpp();
    expect(dispatch).not.toHaveBeenCalled();
  });

  it('forgets a router that stopped serving PPP', async () => {
    await store.storePppUsers(device, servers, secrets('joao'));
    await store.storePppSessions(device, [session('joao', '1h')], [], at(0));
    await store.forgetConcentrator(device);
    expect(await get('/')).toEqual([]);
    expect(await db.query(`SELECT 1 FROM ppp_sessions WHERE ended_at IS NULL`)).toEqual([]);
  });
});
