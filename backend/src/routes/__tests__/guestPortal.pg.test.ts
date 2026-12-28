/**
 * The guests' page against a real database and a pretend router: what must be
 * filled in before it opens, what is kept and how, and what is deleted.
 * Runs when PG_E2E_URL names a test database; skipped otherwise.
 */
let currentUser: Record<string, unknown> = { userId: 1, username: 'ana', role: 'admin' };
const pass = (_q: unknown, _s: unknown, next: () => void) => next();
jest.mock('../../middleware/auth', () => ({
  ...jest.requireActual('../../middleware/auth'),
  requireAuth: (req: { user?: unknown }, _s: unknown, next: () => void) => { req.user = { ...currentUser }; next(); },
}));
jest.mock('../../services/changeGuard/deviceLock', () => ({
  ...jest.requireActual('../../services/changeGuard/deviceLock'),
  deviceWriteLock: () => pass, tryDeviceLock: jest.fn(async () => () => {}),
}));
jest.mock('../../middleware/rateLimitRedis', () => ({ rateLimitRedis: () => pass, countHit: jest.fn(async () => ({ count: 1, ttlMs: 1 })) }));
/* eslint-disable @typescript-eslint/no-require-imports */
jest.mock('../../services/changeGuard/guardedRoute', () => ({
  withGuardedChange: jest.fn(async (id: number, _q: unknown, res: { json: (b: unknown) => void; status: (n: number) => { json: (b: unknown) => void } }, _m: unknown, fn: (c: unknown) => Promise<unknown>) => {
    const { DeviceCollector } = require('../../services/mikrotik/DeviceCollector');
    const c = new DeviceCollector(await require('../../config/database').queryOne('SELECT * FROM devices WHERE id = $1', [id]));
    await c.connect();
    try { res.json(await fn(c)); } catch (e) { res.status(500).json({ error: (e as Error).message }); }
  }),
}));
/* eslint-enable @typescript-eslint/no-require-imports */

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

class FakeRouter {
  tables: Record<string, Ros[]> = {};
  keepFiles = true;
  pageAnswers = true;
  private n = 0;
  rows(menu: string): Ros[] { return (this.tables[menu] ??= []); }
  async execute(cmd: string, params: Ros = {}): Promise<Ros[]> {
    const [, menu, verb] = /^(.*)\/([^/]+)$/.exec(cmd)!;
    if (cmd === '/tool/fetch' && !this.pageAnswers) throw new Error('Connection refused');
    const rows = this.rows(menu!);
    const i = rows.findIndex((r) => r['.id'] === params['.id']);
    if (verb === 'add') { if (menu !== '/file' || this.keepFiles) rows.push({ '.id': `*${++this.n}`, ...params }); }
    else if (verb === 'set') Object.assign(rows[i]!, params);
    else if (verb === 'remove') rows.splice(i, 1);
    else return rows.map((r) => ({ ...r }));
    return [];
  }
}

const HS = '/ip/hotspot';
const GUEST = { first_name: 'Marina', last_name: 'Alves Costa', cpf: '529.982.247-25', phone: '(65) 99999-1234', adult: true, accept: true };
const LINK = 'http://10.5.50.1/login';
const MAC = 'AA:BB:CC:00:11:22';

suite('guest portal', () => {
  /* eslint-disable @typescript-eslint/no-require-imports */
  let db: typeof import('../../config/database');
  let access: typeof import('../../services/guestPortal/access');
  let registrations: typeof import('../../services/guestPortal/registrations');
  let app: express.Express;
  let guests: express.Express;
  let router: FakeRouter;
  let deviceId: number;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mtm-e2e-portal-'));
  const api = (method: 'get' | 'post' | 'put' | 'delete', url: string, body?: object) => request(app)[method](`/p${url}`).query({ deviceId }).send(body);
  const config = async (over: object = {}) => ({
    ...(await api('get', '/')).body.config, controller: 'Pousada Exemplo Ltda', document: '11.222.333/0001-81', contact: 'privacidade@exemplo.com', free: true, ...over,
  });
  const open = async (over: object = {}) => {
    const r = await api('put', '/', { config: await config(over), enabled: true, reviewed: true });
    expect(r.body).toEqual({ ok: true, enabled: true });
    expect((await api('post', '/router', { server: 'guest' })).body).toEqual({ ok: true });
    return new URL((await api('get', '/')).body.url).pathname;
  };
  const enter = (page: string, body: object, cookie = '') => request(guests).post(`${page}/entrar`).set('Cookie', cookie).send({ kind: 'voucher', code: 'ABCD-2345', mac: MAC, link: LINK, ...body });
  const cookieOf = (r: request.Response) => String(r.headers['set-cookie']).split(';')[0]!;

  beforeAll(async () => {
    const url = new URL(PG!);
    if (!/e2e|test/i.test(url.pathname)) throw new Error('PG_E2E_URL must name a test database');
    const admin = new Client({ connectionString: PG });
    await admin.connect();
    await admin.query(`DROP DATABASE IF EXISTS mtm_e2e_portal WITH (FORCE)`);
    await admin.query(`CREATE DATABASE mtm_e2e_portal`);
    await admin.end();
    url.pathname = '/mtm_e2e_portal';
    process.env.DATABASE_URL = url.toString();
    process.env.SECRETS_DIR = dir;
    jest.resetModules();
    require('../../utils/secrets').initSecrets();
    db = require('../../config/database');
    const { runMigrations } = require('../../db/migrate');
    await runMigrations();
    await runMigrations();
    const { DeviceCollector } = require('../../services/mikrotik/DeviceCollector');
    jest.spyOn(DeviceCollector.prototype, 'connect').mockImplementation(async function (this: unknown) { (this as { client: unknown }).client = router; });
    jest.spyOn(DeviceCollector.prototype, 'disconnect').mockImplementation(() => {});
    access = require('../../services/guestPortal/access');
    registrations = require('../../services/guestPortal/registrations');
    app = express();
    app.use(express.json({ limit: '1mb' }));
    app.use('/p', require('../guestPortal').default);
    app.use(require('../../middleware/errorHandler').errorHandler);
    guests = require('../../services/guestPortal/app').guestApp();
    jest.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterAll(async () => { await db?.pool.end(); fs.rmSync(dir, { recursive: true, force: true }); });
  beforeEach(async () => {
    currentUser = { userId: 1, username: 'ana', role: 'admin' };
    router = new FakeRouter();
    router.rows(HS).push({ '.id': '*1', name: 'guest', interface: 'bridge-guest', profile: 'guest-prof' });
    router.rows(`${HS}/profile`).push({ '.id': '*2', name: 'guest-prof', 'html-directory': 'flash/hotspot', 'login-by': 'http-chap', 'dns-name': 'wifi.guest' });
    router.rows(`${HS}/user/profile`).push({ '.id': '*3', name: 'guest-guest' });
    await db.query(`DELETE FROM devices`);
    await db.query(`DELETE FROM audit_log`);
    deviceId = (await db.query<{ id: number }>(
      `INSERT INTO devices (name, ip_address, api_username, api_password_encrypted, status, hotspot_enabled) VALUES ('r', '198.51.100.1', 'x', $1, 'online', TRUE) RETURNING id`,
      [require('../../utils/crypto').encrypt('x')]))[0]!.id;
    expect((await api('put', '/settings', { host: 'https://WiFi.exemplo.com.br/' })).body).toEqual({ host: 'wifi.exemplo.com.br', auto_certificate: false });
  });

  it('stays shut until someone answers for the data and has read the texts', async () => {
    const save = async (over: object, more: object = {}) => (await api('put', '/', { config: await config(over), enabled: true, reviewed: true, ...more })).body.error;
    expect(await save({ controller: '' })).toMatch(/responsável pelos dados/);
    expect(await save({ contact: '' })).toMatch(/contato/);
    expect(await save({ document: '11.222.333/0001-82' })).toMatch(/CNPJ ou CPF inválido/);
    expect(await save({ privacy: '' })).toMatch(/aviso de privacidade/);
    expect(await save({ voucher: false, free: false })).toMatch(/forma de acesso/);
    expect(await save({}, { reviewed: false })).toMatch(/revisados/);
    expect((await api('put', '/', { config: await config(), enabled: false })).body).toEqual({ ok: true, enabled: false });
    const { body } = await api('get', '/');
    expect((await request(guests).get(new URL(body.url).pathname)).status).toBe(404);
    expect((await api('post', '/router', { server: 'guest' })).status).toBe(400);
    expect(router.rows('/file')).toEqual([]);
  });

  it('puts the page on the router, and takes it off again', async () => {
    await open();
    const profile = router.rows(`${HS}/profile`)[0]!;
    expect(profile).toMatchObject({ 'html-directory': 'flash/itiger-portal', 'login-by': 'http-chap,http-pap' });
    expect(router.rows('/file').find((f) => f['name'] === 'flash/itiger-portal/login.html')!['contents']).toContain('action="https://wifi.exemplo.com.br/w/');
    expect(router.rows(`${HS}/walled-garden/ip`)).toMatchObject([{ 'dst-host': 'wifi.exemplo.com.br', action: 'accept' }]);
    // Again, after a change: nothing twice, and what was there first is remembered.
    await open({ title: 'Outro' });
    expect(router.rows('/file').filter((f) => f['name'] === 'flash/itiger-portal/login.html')).toHaveLength(1);
    expect(router.rows(`${HS}/walled-garden/ip`)).toHaveLength(1);
    await api('delete', '/router');
    expect(profile).toMatchObject({ 'html-directory': 'flash/hotspot', 'login-by': 'http-chap' });
    expect(router.rows(`${HS}/walled-garden/ip`)).toEqual([]);
  });

  it('sends guests straight to this server when it is on the same network, and only then', async () => {
    const nat = () => router.rows('/ip/firewall/nat');
    const session = { name: 'x', via: 'api', address: '192.168.10.5' };
    router.rows('/user/active').push(session);
    await open();
    expect(nat()).toEqual([]); // Not a neighbour.
    router.rows('/ip/address').push({ address: '192.168.10.30/24', interface: 'ether1' });
    router.pageAnswers = false;
    await open();
    expect(nat()).toEqual([]);
    router.pageAnswers = true;
    await open();
    await open();
    expect(nat()).toMatchObject([{ chain: 'pre-hotspot', action: 'dst-nat', 'dst-port': '443', 'to-addresses': '192.168.10.5', 'to-ports': '18443' }]);
    expect(router.rows('/ip/firewall/address-list')).toMatchObject([{ address: 'wifi.exemplo.com.br' }]);
    expect(router.rows('/ip/firewall/filter')).toMatchObject([{ chain: 'forward', action: 'accept', 'dst-address': '192.168.10.5', 'dst-port': '18443' }]);
    expect(router.rows(`${HS}/walled-garden/ip`)).toHaveLength(2);
    // Somewhere else, that address is nobody: the router turns the way off by itself.
    expect(router.rows('/tool/netwatch')).toMatchObject([{ host: '192.168.10.5', port: '18443', 'down-script': expect.stringContaining('/ip/firewall/nat/disable [find chain=pre-hotspot ') }]);
    await api('delete', '/router');
    for (const menu of ['/ip/firewall/nat', '/ip/firewall/filter', '/ip/firewall/address-list', '/tool/netwatch', `${HS}/walled-garden/ip`]) expect(router.rows(menu)).toEqual([]);
  });

  it("leaves the router's own page when the files don't stay", async () => {
    await api('put', '/', { config: await config(), enabled: true, reviewed: true });
    router.keepFiles = false;
    expect((await api('post', '/router', { server: 'guest' })).body.error).toMatch(/didn't keep/);
    expect(router.rows(`${HS}/profile`)[0]!['html-directory']).toBe('flash/hotspot');
  });

  it('checks the form, keeps it encrypted, and sends the guest to the router', async () => {
    const page = await open();
    for (const [over, error] of [
      [{ cpf: '529.982.247-24' }, /CPF inválido/], [{ cpf: '111.111.111-11' }, /CPF inválido/], [{ phone: '3333-4444' }, /Celular inválido/], [{ phone: '' }, /Celular inválido/],
      [{ first_name: ' ' }, /seu nome/], [{ last_name: '' }, /sobrenome/], [{ last_name: '123' }, /sobrenome/], [{ first_name: undefined, last_name: undefined, name: 'Marina' }, /sobrenome/], [{ adult: false }, /18 anos/], [{ accept: false }, /aceite os termos/], [{ code: '' }, /código/],
      [{ link: 'https://golpe.example/login' }, /Conecte-se ao Wi-Fi/], [{ link: 'javascript:alert(1)' }, /Conecte-se ao Wi-Fi/],
    ] as [object, RegExp][]) {
      const r = await enter(page, { ...GUEST, ...over });
      expect(r.status).toBe(400);
      expect(r.body.error).toMatch(error);
    }
    expect(await db.query(`SELECT 1 FROM guest_registrations`)).toEqual([]);

    // An address this page doesn't ask for is not kept, even if sent.
    const r = await enter(page, { ...GUEST, address: { postal_code: '78000000', street: 'Rua Secreta' } });
    expect(r.body.go).toBe('http://10.5.50.1/login?username=ABCD-2345&password=');
    expect(String(r.headers['set-cookie'])).toMatch(/HttpOnly.*Secure/i);
    const [row] = await db.query<Record<string, string>>(`SELECT * FROM guest_registrations`);
    expect(JSON.stringify(row)).not.toMatch(/Marina|52998224725|99999/);
    expect(registrations.guestData(row as never)).toEqual({ name: 'Marina Alves Costa', cpf: '52998224725', phone: '65999991234', address: null });
    expect((await enter(page, { ...GUEST, link: 'https://wifi.guest/login' })).body.go).toMatch(/^https:\/\/wifi\.guest\/login\?/);

    // A page opened before the update still sends the whole name in one field.
    expect((await enter(page, { ...GUEST, first_name: undefined, last_name: undefined, name: 'Marina Alves Costa' })).status).toBe(200);

    // The same phone doesn't fill it in again, until the wording changes.
    const cookie = cookieOf(r);
    expect((await request(guests).get(page).set('Cookie', cookie)).text).toContain('data-cadastro="1"');
    expect((await enter(page, { code: 'WXYZ-6789' }, cookie)).body.go).toContain('WXYZ-6789');
    await open({ retention_months: 6 });
    expect((await enter(page, {}, cookie)).body.error).toMatch(/18 anos/);
    expect(await db.query(`SELECT 1 FROM guest_portal_texts`)).toHaveLength(2);
  });

  it('gives free access once a day per person, on the router with a deadline', async () => {
    const page = await open();
    const r = await enter(page, { ...GUEST, kind: 'free' });
    const user = router.rows(`${HS}/user`)[0]!;
    expect(user).toMatchObject({ 'limit-uptime': '1800s', profile: 'guest-guest', comment: 'cadastro grátis' });
    expect(r.body.go).toBe(`http://10.5.50.1/login?username=${user['name']}&password=${user['password']}`);
    expect((await enter(page, { ...GUEST, kind: 'free', mac: 'AA:BB:CC:00:11:33' })).status).toBe(409);
    expect((await enter(page, { ...GUEST, kind: 'free', cpf: '123.456.789-09' })).body.error).toMatch(/volta em 24 h/);
    const many = await Promise.all(['390.533.447-05', '111.444.777-35', '935.411.347-80'].map((cpf, i) => enter(page, { ...GUEST, kind: 'free', cpf, mac: `AA:BB:CC:00:22:0${i}` })));
    expect(many.map((m) => m.status)).toEqual([200, 200, 200]);
    expect(router.rows(`${HS}/user`)).toHaveLength(4);
    await open({ free: false });
    expect((await enter(page, { ...GUEST, kind: 'free' })).status).toBe(400);
  });

  it('notes when a registered guest was connected, and nothing else', async () => {
    const page = await open();
    await enter(page, GUEST);
    router.rows(`${HS}/active`).push({ '.id': '*A', user: 'ABCD-2345', address: '10.5.50.9', 'mac-address': MAC, uptime: '5m' },
      { '.id': '*B', user: 'sem-cadastro', address: '10.5.50.8', 'mac-address': 'AA:BB:CC:00:11:44', uptime: '1h' });
    await access.watchConnections();
    await access.watchConnections();
    const { body: list } = await api('post', '/registrations/search', {});
    expect(list).toMatchObject({ page: 1, total: 1, rows: [{ name: 'Marina C.', cpf: '***.982.247-**', kind: 'voucher', online: true }] });
    router.tables[`${HS}/active`] = [];
    await access.watchConnections();
    const { body: one } = await api('get', `/registrations/${list.rows[0].id}`);
    expect(one).toMatchObject({ data: { cpf: '52998224725' }, accesses: [{ username: 'ABCD-2345' }], connections: [{ ip: '10.5.50.9', mac: MAC }] });
    expect(one.connections).toHaveLength(1);
    expect(one.connections[0].ended_at).not.toBeNull();
    expect((await db.query<{ summary: string }>(`SELECT summary FROM audit_log ORDER BY id`)).map((a) => a.summary))
      .toEqual(['Abriu a lista de cadastros de visitantes', `Consultou o cadastro de visitante ${one.id}`]);

    // Found by CPF, corrected, and only by an administrator.
    expect((await api('post', '/registrations/search', { cpf: '529.982.247-25' })).body.rows).toHaveLength(1);
    expect((await api('post', '/registrations/search', { cpf: '123.456.789-09' })).body.rows).toHaveLength(0);
    expect((await api('put', `/registrations/${one.id}`, { ...one.data, first_name: 'Marina', last_name: 'Alves Lima' })).status).toBe(200);
    expect((await api('get', `/registrations/${one.id}`)).body.data.name).toBe('Marina Alves Lima');
    // More than one page of them, and a page past the end.
    await db.query(`INSERT INTO guest_registrations (portal_id, cpf_hash, token_hash, text_id, data_encrypted) SELECT portal_id, 'x' || n, 'x' || n, text_id, data_encrypted FROM guest_registrations, generate_series(1, 24) n`);
    const ids = async (page: number, size?: number) => { const { body } = await api('post', '/registrations/search', { page, size }); return [body.page, body.total, body.rows.length, body.rows.at(-1).id]; };
    expect((await ids(1)).slice(0, 3)).toEqual([1, 25, 20]);
    expect(await ids(9)).toEqual([2, 25, 5, one.id]);
    expect(await ids(1, 50)).toEqual([1, 25, 25, one.id]);
    currentUser = { userId: 2, username: 'op', role: 'operator' };
    expect((await api('post', '/registrations/search', {})).status).toBe(403);
    expect((await api('get', `/registrations/${one.id}`)).status).toBe(403);
    expect((await api('get', '/')).body.counts).toBeNull();
  });

  it('keeps what each access used and what is left, for administrators', async () => {
    const page = await open();
    const usage = async (over: object = {}) => (await request(app).post('/p/usage').send(over)).body;
    const free = await enter(page, { ...GUEST, kind: 'free' });
    expect(free.status).toBe(200);
    const login = String(router.rows(`${HS}/user`)[0]!['name']);
    await enter(page, { ...GUEST, cpf: '123.456.789-09', code: 'DADO-2345', mac: 'AA:BB:CC:00:11:33' });
    await enter(page, { ...GUEST, cpf: '390.533.447-05', code: 'ERRO-9999', mac: 'AA:BB:CC:00:11:55' });
    // A voucher that counts the time online and has a data limit; the router leaves the open session out of the user.
    router.rows(`${HS}/user`).push({ '.id': '*90', name: 'DADO-2345', uptime: '10m', 'bytes-in': '100', 'bytes-out': '900', 'limit-uptime': '1h', 'limit-bytes-total': '10000' });
    const active = [
      { '.id': '*A', user: login, address: '10.5.50.9', 'mac-address': MAC, uptime: '5m', 'bytes-in': '200', 'bytes-out': '3000' },
      { '.id': '*B', user: 'DADO-2345', address: '10.5.50.8', 'mac-address': 'AA:BB:CC:00:11:33', uptime: '20m', 'bytes-in': '1000', 'bytes-out': '2000' }];
    router.tables[`${HS}/active`] = active;
    await access.watchConnections();
    await db.query(`UPDATE hotspot_vouchers SET first_used_at = NOW() - INTERVAL '5 minutes', expires_at = NOW() + INTERVAL '25 minutes' WHERE name = $1`, [login]);
    active[0]!['bytes-out'] = '5000';
    await access.watchConnections();
    const all = await usage();
    // The code that never let anyone in isn't there.
    expect(all.rows).toMatchObject([
      { code: 'DADO-2345', kind: 'voucher', state: 'online', name: 'Marina C.', total_seconds: 3600, left_seconds: 1800, total_bytes: 10_000, left_bytes: 6000, downloaded: 2000, uploaded: 1000, connections: 1 },
      { code: login, kind: 'free', state: 'online', total_seconds: 1800, left_seconds: null, downloaded: 5000, uploaded: 200 }]);
    expect(all.rows[1].online_seconds).toBeGreaterThanOrEqual(300);
    expect(all).toMatchObject({ page: 1, totals: { accesses: 2, online: 2, downloaded: 7000, uploaded: 1200, states: { online: 2, active: 0, unused: 0, ended: 0 } }, routers: [{ id: deviceId, keeps: true }] });
    expect(JSON.stringify(all)).not.toMatch(/12345678909|data_encrypted|65999991234/);

    // Out and back within the minute: the count starts again, and nothing is lost.
    Object.assign(active[0]!, { uptime: '10s', 'bytes-out': '40', 'bytes-in': '10' });
    router.tables[`${HS}/active`] = [active[0]!];
    await access.watchConnections();
    expect((await usage({ text: login })).rows).toMatchObject([{ connections: 2, downloaded: 5040, uploaded: 210 }]);
    expect((await usage({ state: 'active' })).totals).toMatchObject({ accesses: 1, online: 0, states: { online: 1, active: 1 } });
    expect((await usage({ state: 'active' })).rows).toMatchObject([{ code: 'DADO-2345', left_seconds: 3000 }]);

    // Deleted or ended by hand, and later off the router: the history stays.
    router.tables[`${HS}/active`] = [];
    await db.query(`UPDATE hotspot_vouchers SET expires_at = NOW() - INTERVAL '1 second', expired_at = NOW() WHERE name = $1`, [login]);
    await access.watchConnections();
    expect(await db.query(`SELECT 1 FROM hotspot_vouchers`)).toEqual([]);
    const { rows: [over] } = await usage({ state: 'ended' });
    expect(over).toMatchObject({ code: login, total_seconds: 1800, downloaded: 5040 });
    expect((await api('get', `/registrations/${over.registration_id}`)).body).toMatchObject({ usage: [{ code: login }], connections: [{ downloaded: 40 }, { downloaded: 5000 }] });

    expect((await usage({ text: '529.982.247-25' })).rows).toHaveLength(1);
    expect((await usage({ text: 'aa:bb:cc:00:11:33' })).rows).toHaveLength(1);
    expect((await usage({ from: new Date(Date.now() + 60_000).toISOString() })).rows).toEqual([]);
    expect((await usage({ device_id: deviceId + 999 })).error).toMatch(/Filtro inválido/);
    const lines = async () => Number((await db.query<{ n: string }>(`SELECT COUNT(*) AS n FROM audit_log`))[0]!.n);
    const before = await lines();
    await usage({ again: true });
    expect(await lines()).toBe(before);
    currentUser = { userId: 2, username: 'op', role: 'operator' };
    expect(await usage()).toMatchObject({ rows: [], routers: [] });
  });

  it("keeps no amount of data while the page's notice doesn't mention it", async () => {
    const page = await open();
    await enter(page, GUEST);
    expect((await db.query<{ privacy: string }>(`SELECT privacy FROM guest_portal_texts`))[0]!.privacy).toMatch(/CONSUMO DO SEU ACESSO/);
    await db.query(`UPDATE guest_portals SET config = config - 'keep_usage'`);
    expect((await api('get', '/')).body.config.keep_usage).toBe(false);
    router.rows(`${HS}/active`).push({ '.id': '*A', user: 'ABCD-2345', address: '10.5.50.9', 'mac-address': MAC, uptime: '5m', 'bytes-in': '200', 'bytes-out': '3000' });
    await access.watchConnections();
    expect((await request(app).post('/p/usage').send({})).body).toMatchObject({ rows: [{ downloaded: null, uploaded: null, connections: 1 }], routers: [{ keeps: false }] });
  });

  it('deletes by itself when the time is up', async () => {
    const page = await open({ retention_months: 3 });
    await enter(page, GUEST);
    await enter(page, { ...GUEST, cpf: '123.456.789-09' });
    await access.watchConnections();
    expect(await registrations.purgeExpired()).toBe(0);
    await db.query(`UPDATE guest_registrations SET last_access_at = NOW() - INTERVAL '4 months' WHERE id = (SELECT MIN(id) FROM guest_registrations)`);
    expect(await registrations.purgeExpired()).toBe(1);
    expect(await db.query(`SELECT 1 FROM guest_accesses`)).toHaveLength(1);
  });

  it("takes a guest's request without telling whether they are registered", async () => {
    const page = await open();
    const ask = (body: object) => request(guests).post(`${page}/meus-dados`).send({ kind: 'exclusao', first_name: 'Marina', last_name: 'Costa', cpf: GUEST.cpf, contact: '65 99999-1234', ...body });
    const r = await ask({});
    expect(r.status).toBe(201);
    expect(Object.keys(r.body)).toEqual(['protocol']);
    expect((await ask({ cpf: '1' })).status).toBe(400);
    expect((await ask({ last_name: '' })).status).toBe(400);
    const { body: [asked] } = await api('get', '/requests');
    expect(asked).toMatchObject({ protocol: r.body.protocol, kind: 'exclusao', data: { cpf: '52998224725' }, closed_at: null });
    expect(new Date(asked.due_at).getTime() - Date.now()).toBeGreaterThan(14 * 86_400_000);
    expect((await api('put', `/requests/${asked.id}`, { answer: '' })).status).toBe(400);
    expect((await api('put', `/requests/${asked.id}`, { answer: 'Dados apagados.' })).status).toBe(200);
    expect((await api('put', `/requests/${asked.id}`, { answer: 'De novo' })).status).toBe(404);
  });

  it('has nothing of the panel, and shows no text that came in the address', async () => {
    const page = await open({ title: '<img src=x onerror=alert(1)>', ask_address: true });
    for (const url of ['/', '/api/health', '/api/devices', '/login', '/index.html', '/w/inexistente1']) expect((await request(guests).get(url)).status).toBe(404);
    const r = await request(guests).get(page).query({ err: '<b>ligue 0800</b>', mac: MAC, link: LINK });
    expect(r.text).not.toMatch(/ligue 0800|<img src=x/);
    expect(r.text).toContain('Não foi possível entrar');
    expect(r.text).toContain('CEP (opcional)');
    expect(r.headers['content-security-policy']).toContain("default-src 'none'");
    for (const part of ['/privacidade', '/termos']) expect((await request(guests).get(page + part)).text).toContain('Pousada Exemplo Ltda');
    expect((await request(guests).get(`${page}/privacidade`)).text).toMatch(/11\.222\.333\/0001-81[\s\S]*Endereço, se você quiser informar: emitir nota ou recibo/);
    expect((await request(guests).get('/estatico/fonte/lora')).headers['content-type']).toBe('font/woff2');
    expect((await request(guests).get('/estatico/fonte/__proto__')).status).toBe(404);
  });
});
