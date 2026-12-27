/**
 * Guest Wi-Fi against a real database and a pretend router: vouchers that end
 * on the clock, what a read-only account sees, and what setup writes.
 * Runs when PG_E2E_URL names a test database; skipped otherwise.
 */
let currentUser: Record<string, unknown> = { userId: 1, role: 'admin' };
const pass = (_q: unknown, _s: unknown, next: () => void) => next();
jest.mock('../../middleware/auth', () => ({
  ...jest.requireActual('../../middleware/auth'),
  requireAuth: (req: { user?: unknown }, _s: unknown, next: () => void) => { req.user = { ...currentUser }; next(); },
}));
jest.mock('../../services/changeGuard/deviceLock', () => ({
  ...jest.requireActual('../../services/changeGuard/deviceLock'),
  deviceWriteLock: () => pass, tryDeviceLock: jest.fn(async () => () => {}),
}));

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { Client } from 'pg';
import express from 'express';
import request from 'supertest';

type Ros = Record<string, string>;
const PG = process.env.PG_E2E_URL;
const suite = PG ? describe : describe.skip;
jest.setTimeout(120_000);

/** Enough of RouterOS for the hotspot: tables of rows, with add, set, remove and print. */
class FakeRouter {
  tables: Record<string, Ros[]> = {};
  failAfter = Infinity;
  private n = 0;
  rows(menu: string): Ros[] { return (this.tables[menu] ??= []); }
  async execute(cmd: string, params: Ros = {}): Promise<Ros[]> {
    const [, menu, verb] = /^(.*)\/([^/]+)$/.exec(cmd)!;
    const rows = this.rows(menu!);
    if (verb === 'add') {
      if (menu === '/ip/hotspot/user' && --this.failAfter < 0) throw new Error('router went away');
      const { 'place-before': before, ...row } = params;
      const id = `*${++this.n}`;
      const at = before ? rows.findIndex((r) => r['.id'] === before) : rows.length;
      rows.splice(at < 0 ? rows.length : at, 0, { '.id': id, ...row });
      return [{ ret: id }];
    }
    const i = rows.findIndex((r) => r['.id'] === params['.id']);
    if (verb === 'set') Object.assign(rows[i]!, params);
    else if (verb === 'remove') rows.splice(i, 1);
    else return rows.map((r) => ({ ...r }));
    return [];
  }
  async executeMany(reads: { command: string }[]): Promise<{ rows: Ros[] }[]> {
    return Promise.all(reads.map(async (r) => ({ rows: await this.execute(r.command) })));
  }
}

suite('guest Wi-Fi', () => {
  /* eslint-disable @typescript-eslint/no-require-imports */
  let db: typeof import('../../config/database');
  let vouchers: typeof import('../../services/guestVouchers');
  let Collector: typeof import('../../services/mikrotik/DeviceCollector').DeviceCollector;
  let lock: jest.Mock;
  let app: express.Express;
  let router: FakeRouter;
  let deviceId: number;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mtm-e2e-guest-'));
  const make = (body: object) => request(app).post('/g/vouchers').send({ deviceId, ...body });
  const users = async () => (await request(app).get(`/g/users?deviceId=${deviceId}`)).body as Record<string, unknown>[];
  const HS = '/ip/hotspot';

  beforeAll(async () => {
    const url = new URL(PG!);
    if (!/e2e|test/i.test(url.pathname)) throw new Error('PG_E2E_URL must name a test database');
    const admin = new Client({ connectionString: PG });
    await admin.connect();
    await admin.query(`DROP DATABASE IF EXISTS mtm_e2e_guest WITH (FORCE)`);
    await admin.query(`CREATE DATABASE mtm_e2e_guest`);
    await admin.end();
    url.pathname = '/mtm_e2e_guest';
    process.env.DATABASE_URL = url.toString();
    process.env.SECRETS_DIR = dir;
    jest.resetModules();
    require('../../utils/secrets').initSecrets();
    db = require('../../config/database');
    const { runMigrations } = require('../../db/migrate');
    await runMigrations();
    await runMigrations();
    Collector = require('../../services/mikrotik/DeviceCollector').DeviceCollector;
    jest.spyOn(Collector.prototype, 'connect').mockImplementation(async function (this: unknown) { (this as { client: unknown }).client = router; });
    jest.spyOn(Collector.prototype, 'disconnect').mockImplementation(() => {});
    vouchers = require('../../services/guestVouchers');
    lock = require('../../services/changeGuard/deviceLock').tryDeviceLock;
    app = express();
    app.use(express.json());
    app.use('/g', require('../guestWifi').default);
  });
  afterAll(async () => { await db?.pool.end(); fs.rmSync(dir, { recursive: true, force: true }); });
  beforeEach(async () => {
    currentUser = { userId: 1, role: 'admin' };
    router = new FakeRouter();
    await db.query(`DELETE FROM devices`);
    deviceId = (await db.query<{ id: number }>(
      `INSERT INTO devices (name, ip_address, api_username, api_password_encrypted, status) VALUES ('r', '198.51.100.1', 'x', $1, 'online') RETURNING id`,
      [require('../../utils/crypto').encrypt('x')]))[0]!.id;
  });

  it('ends a voucher a day after its first login, not after a day online', async () => {
    const { body } = await make({ count: 2, durationHours: 24, validity: 'first_login' });
    const [code, other] = body.codes as [string, string];
    expect(router.rows(`${HS}/user`)[0]).toMatchObject({ name: code, 'limit-uptime': '86400s' });
    await vouchers.checkVouchers();
    expect((await users())[0]).toMatchObject({ voucher_expires_at: null, voucher_expired: false });

    const user = router.rows(`${HS}/user`).find((u) => u['name'] === code)!;
    router.rows(`${HS}/active`).push({ '.id': '*A', user: code, uptime: '5m' }, { '.id': '*B', user: 'someone', uptime: '1h' });
    router.rows(`${HS}/cookie`).push({ '.id': '*C', user: code });
    await vouchers.checkVouchers();
    expect(new Date((await users())[0]!.voucher_expires_at as string).getTime()).toBeGreaterThan(Date.now() + 23 * 3600_000);
    expect(user['disabled']).toBeUndefined();

    await db.query(`UPDATE hotspot_vouchers SET expires_at = NOW() - INTERVAL '1 second' WHERE name = $1`, [code]);
    await vouchers.checkVouchers();
    expect(user['disabled']).toBe('yes');
    expect(router.rows(`${HS}/active`).map((s) => s['.id'])).toEqual(['*B']);
    expect(router.rows(`${HS}/cookie`)).toEqual([]);
    expect((await users()).map((u) => [u.name, u.voucher_expired])).toEqual([[code, true], [other, false]]);
  });

  it('ends an event on its date, even for a voucher nobody used', async () => {
    const validUntil = new Date(Date.now() + 3600_000).toISOString();
    await make({ count: 3, validity: 'until', validUntil });
    await vouchers.checkVouchers();
    expect(router.rows(`${HS}/user`).some((u) => u['disabled'])).toBe(false);
    await db.query(`UPDATE hotspot_vouchers SET expires_at = NOW()`);
    await vouchers.checkVouchers();
    expect(router.rows(`${HS}/user`).every((u) => u['disabled'] === 'yes')).toBe(true);
    expect((await make({ validity: 'until', validUntil: '2020-01-01' })).status).toBe(400);
    expect((await make({ validity: 'until' })).status).toBe(400);
    expect((await make({ validity: 'first_login' })).status).toBe(400);
  });

  it('waits while someone else is changing the router', async () => {
    await make({ validity: 'until', validUntil: new Date(Date.now() + 3600_000).toISOString() });
    await db.query(`UPDATE hotspot_vouchers SET expires_at = NOW()`);
    lock.mockResolvedValueOnce(null);
    await vouchers.checkVouchers();
    expect(router.rows(`${HS}/user`)[0]!['disabled']).toBeUndefined();
  });

  it('keeps nothing for the vouchers the API always made, and forgets deleted ones', async () => {
    const kept = async () => (await db.query(`SELECT 1 FROM hotspot_vouchers`)).length;
    await make({ durationHours: 1.5 });
    expect(router.rows(`${HS}/user`)[0]).toMatchObject({ 'limit-uptime': '5400s' });
    expect(await kept()).toBe(0);
    await make({ durationHours: 1, validity: 'first_login' });
    expect(await kept()).toBe(1);
    await request(app).delete(`/g/users/${encodeURIComponent(router.rows(`${HS}/user`)[1]!['.id']!)}?deviceId=${deviceId}`);
    expect(await kept()).toBe(0);
  });

  it('hands over the vouchers it made when the router stops halfway', async () => {
    router.failAfter = 2;
    const r = await make({ count: 5, durationHours: 1 });
    expect(r.body).toMatchObject({ created: 2, warning: expect.stringContaining('Only 2 of 5') });
    expect(r.body.codes).toEqual(router.rows(`${HS}/user`).map((u) => u['name']));
  });

  it('never shows a code to a read-only account', async () => {
    const { body } = await make({ count: 1, durationHours: 1 });
    router.rows(`${HS}/active`).push({ '.id': '*A', user: body.codes[0] });
    currentUser = { userId: 2, role: 'viewer' };
    for (const at of ['users', 'active']) {
      const r = await request(app).get(`/g/${at}?deviceId=${deviceId}`);
      expect(r.body).toHaveLength(1);
      expect(r.text).not.toContain(body.codes[0]);
    }
  });

  describe('setup', () => {
    const opts = { name: 'guest', gatewayCidr: '10.5.50.1/24', poolRange: '10.5.50.10-10.5.50.254', masquerade: true };
    const collector = async () => {
      const [row] = await db.query<import('../../services/mikrotik/DeviceCollector').DeviceRow>(`SELECT * FROM devices WHERE id = $1`, [deviceId]);
      const c = new Collector(row!);
      await c.connect();
      return c;
    };
    const filter = () => router.rows('/ip/firewall/filter');

    it('isolates the guests, once, and stops when asked', async () => {
      router.rows('/interface').push({ '.id': '*i', name: 'br-guest', type: 'bridge' });
      filter().push({ '.id': '*f', chain: 'forward', action: 'fasttrack-connection' });
      const c = await collector();
      await c.setupGuestNetwork({ ...opts, interfaceName: 'br-guest', isolate: true });
      expect(filter().map((r) => r['action'])).toEqual(['drop', 'drop', 'drop', 'fasttrack-connection']);
      const server = router.rows(HS)[0]!['name']!;
      await c.isolateGuests(server, 'br-guest');
      expect(filter()).toHaveLength(4);
      const overview = (await request(app).get(`/g/overview?deviceId=${deviceId}`)).body;
      expect(overview.servers[0].isolated).toBe('true');
      await c.stopIsolatingGuests(server);
      expect(filter().map((r) => r['.id'])).toEqual(['*f']);
    });

    it('writes nothing when the interface is wrong or inside a bridge', async () => {
      router.rows('/interface').push({ '.id': '*i', name: 'ether2' }, { '.id': '*b', name: 'bridge' });
      router.rows('/interface/bridge/port').push({ '.id': '*p', interface: 'ether2', bridge: 'bridge' });
      const c = await collector();
      await expect(c.setupGuestNetwork({ ...opts, interfaceName: 'ether9' })).rejects.toThrow('no interface named');
      await expect(c.setupGuestNetwork({ ...opts, interfaceName: 'ether2' })).rejects.toThrow('is a port of the bridge');
      expect(router.rows(HS)).toEqual([]);
      expect(router.rows('/ip/pool')).toEqual([]);
    });

    describe('a router with no configuration', () => {
      const wan = { '.id': '*w', address: '192.168.10.30/24', interface: 'ether1' };
      const options = { kit: 'rb4011' as const, ports: ['ether4', 'ether5'], gateway: '10.50.0.1/22', rate: '10M/10M' };
      let applyKit: typeof import('../../services/routerKit/apply').applyKit;
      beforeEach(() => {
        applyKit = require('../../services/routerKit/apply').applyKit;
        router.rows('/system/resource').push({ version: '7.20.6 (stable)', 'board-name': 'RB4011iGS+' });
        router.rows('/interface').push(...[1, 2, 3, 4, 5].map((n) => ({ '.id': `*e${n}`, name: `ether${n}`, type: 'ether' })), { '.id': '*b', name: 'bridge-Hotspot', type: 'bridge' });
        router.rows('/ip/address').push({ ...wan });
        router.rows('/ip/route').push({ 'dst-address': '0.0.0.0/0', gateway: '192.168.10.1', active: 'true' });
        router.rows('/ip/dns').push({ 'allow-remote-requests': 'false', 'dynamic-servers': '192.168.10.1' });
        // RouterOS has one row there, set without an id.
        const execute = router.execute.bind(router);
        router.execute = async (cmd, params) => (cmd === '/ip/dns/set' ? (Object.assign(router.rows('/ip/dns')[0]!, params), []) : execute(cmd, params));
      });

      it('makes all of it and leaves the way to the internet alone', async () => {
        router.rows('/interface/bridge/port').push({ '.id': '*p', interface: 'ether5', bridge: 'bridge' });
        filter().push({ '.id': '*f', chain: 'forward', action: 'fasttrack-connection' });
        await applyKit(await collector(), '192.168.10.30', options);
        expect(router.rows('/interface/bridge/port').map((p) => [p['bridge'], p['interface']])).toEqual([['bridge-Hotspot', 'ether4'], ['bridge-Hotspot', 'ether5']]);
        expect(router.rows('/ip/address')).toEqual([wan, expect.objectContaining({ address: '10.50.0.1/22', interface: 'bridge-Hotspot' })]);
        expect(router.rows('/ip/pool')[0]).toMatchObject({ ranges: '10.50.0.10-10.50.3.254' });
        expect(router.rows(HS)[0]).toMatchObject({ name: 'visitantes', interface: 'bridge-Hotspot' });
        expect(router.rows('/ip/firewall/nat')).toEqual([expect.objectContaining({ action: 'masquerade', 'src-address': '10.50.0.0/22' })]);
        expect(router.rows('/ip/dns')[0]).toEqual({ 'allow-remote-requests': 'yes', 'dynamic-servers': '192.168.10.1' });
        // Nothing written names the port, address or network the router is on now.
        expect(JSON.stringify([filter(), router.rows('/ip/firewall/nat')])).not.toMatch(/ether1|192\.168\.10\./);
        expect(filter().filter((r) => r['chain'] === 'forward').map((r) => r['action'])).toEqual(['drop', 'accept', 'accept', 'fasttrack-connection']);
        await expect(applyKit(await collector(), '192.168.10.30', options)).rejects.toThrow('A RB mudou');
      });

      it('writes nothing over a network in use, and asks to be undone when a step fails', async () => {
        await expect(applyKit(await collector(), '192.168.10.30', { ...options, gateway: '192.168.10.1/24' })).rejects.toThrow('A RB mudou');
        expect(router.rows('/interface/bridge')).toEqual([]);
        const execute = router.execute;
        router.execute = async (cmd, params) => { if (cmd === '/ip/hotspot/add') throw new Error('no'); return execute(cmd, params); };
        await expect(applyKit(await collector(), '192.168.10.30', options)).rejects.toMatchObject({ partialApply: true });
      });
    });
  });
});
