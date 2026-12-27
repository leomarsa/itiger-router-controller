/**
 * Choosing an account's sites when it is created or edited, and what an
 * account limited to one site can read anywhere in the API, against a real
 * Postgres.
 *
 * Runs when PG_E2E_URL names a test database (CI and the preflight start one);
 * skipped otherwise. Works in a database of its own, made next to that one.
 */
let currentUser: Record<string, unknown> = {};
jest.mock('../../middleware/auth', () => {
  const actual = jest.requireActual('../../middleware/auth');
  return {
    ...actual,
    // As the real one does for a request that names no site: all of the account's.
    requireAuth: (req: { user?: unknown; siteId?: unknown }, _res: unknown, next: () => void) => {
      const user = JSON.parse(JSON.stringify(currentUser)) as { role: string; siteRoles?: Record<string, string> };
      if (user.siteRoles) req.siteId = Object.keys(user.siteRoles).map(Number);
      req.user = user;
      next();
    },
  };
});
jest.mock('../../config/redis', () => {
  const stub = (): unknown => new Proxy({}, {
    get: (_t, prop) => (prop === 'then' ? undefined : prop === 'status' ? 'ready'
      : () => Promise.resolve(prop === 'set' ? 'OK' : null)),
  });
  return { redis: stub(), limiterRedis: () => stub(), createRedisConnection: () => stub() };
});
jest.mock('../../config/influxdb', () => ({ getQueryApi: jest.fn(), getWriteApi: jest.fn(), bucket: 'test' }));

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { Client } from 'pg';
import request from 'supertest';
import express from 'express';

const PG = process.env.PG_E2E_URL;
const suite = PG ? describe : describe.skip;
jest.setTimeout(120_000);

/** In every name of the other site's things; no answer to the limited account may hold it. */
const MARK = 'zz-other-site';
const PASSWORD = 'Example-2026-Pass!';

/** Routers with reads about devices, by where the server mounts them. */
const MOUNTS: Record<string, string> = {
  devices: 'devices', adoption: 'adoption', clients: 'clients', events: 'events', sessions: 'sessions', proxy: 'proxy',
  backups: 'backups', operations: 'operations', 'guest-wifi': 'guestWifi', 'firmware/mirrors': 'firmwareMirror', firmware: 'firmware',
  topology: 'topology', settings: 'settings', search: 'search', switches: 'switches', routers: 'routers', alerts: 'alerts',
  whatsapp: 'whatsapp', organization: 'organization', wireless: 'wireless', 'network-services': 'networkServices',
  'user-manager': 'userManager', traffic: 'trafficAnalytics', 'dns-sources': 'dnsSources', 'credential-presets': 'credentialPresets',
  'jump-hosts': 'jumpHosts', 'audit-log': 'auditLog', tags: 'tags', 'maintenance-windows': 'maintenanceWindows',
  'config-history': 'configHistory', commands: 'commands', sites: 'sites', 'site-groups': 'siteGroups', romon: 'romon',
  'command-templates': 'commandTemplates', certificates: 'certificates', routing: 'routing', tunnels: 'tunnels', ppp: 'ppp', ptp: 'ptp', system: 'system',
  'reverse-proxy': 'reverseProxy', 'firewall-bans': 'firewallBans', mlag: 'mlag', cgnat: 'cgnat', automation: 'automation',
};

suite('accounts limited to sites', () => {
  /* eslint-disable @typescript-eslint/no-require-imports */
  let db: typeof import('../../config/database');
  let app: express.Express;
  const reads: string[] = [];
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mtm-e2e-user-sites-'));
  const id: Record<string, number> = {};
  const one = async (sql: string, params: unknown[] = []) => (await db.query<{ id: number }>(sql, params))[0]!.id;
  const fleetAdmin = () => ({ userId: id.admin, username: 'root', role: 'admin' });
  const limitsOf = async (userId: number) => (await require('../../utils/siteRoles').loadSiteRoles(userId)) as Record<number, string> | null;

  beforeAll(async () => {
    const base = new URL(PG!);
    if (!/e2e|test/i.test(base.pathname)) throw new Error('PG_E2E_URL must name a test database');
    const name = 'mtm_e2e_user_sites';
    const admin = new Client({ connectionString: PG });
    await admin.connect();
    await admin.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
    await admin.query(`CREATE DATABASE ${name}`);
    await admin.end();
    base.pathname = `/${name}`;
    process.env.DATABASE_URL = base.toString();
    process.env.SECRETS_DIR = dir;
    process.env.BACKUPS_DIR = path.join(dir, 'backups');
    process.env.ENCRYPTION_KEY = 'e2e-user-sites-key-0123456789abcdef012345';
    jest.resetModules();
    require('../../utils/secrets').initSecrets();
    db = require('../../config/database');
    await require('../../db/migrate').runMigrations();

    app = express();
    app.use(express.json());
    for (const [at, file] of Object.entries(MOUNTS)) {
      const router = require(`../${file}`).default as { stack: { route?: { path: string; methods: Record<string, boolean> } }[] };
      app.use(`/api/${at}`, router as unknown as express.Router);
      for (const l of router.stack) if (l.route?.methods.get) reads.push(`/api/${at}${l.route.path === '/' ? '' : l.route.path}`);
    }

    id.admin = await one(`INSERT INTO users (username, password_hash, role) VALUES ('root', 'x', 'admin') RETURNING id`);
    id.A = await one(`INSERT INTO sites (name) VALUES ('own-site') RETURNING id`);
    id.B = await one(`INSERT INTO sites (name) VALUES ('${MARK}') RETURNING id`);
    id.group = await one(`INSERT INTO site_groups (name) VALUES ('${MARK}-group') RETURNING id`);
    await db.query(`UPDATE sites SET group_id = $1 WHERE id = $2`, [id.group, id.B]);
    const device = (n: string, site: number, type = 'router') => one(
      `INSERT INTO devices (name, ip_address, api_username, api_password_encrypted, device_type, site_id, status, location_lat, location_lng)
       VALUES ($1, $2, 'u', $5, $4, $3, 'online', -15, -56) RETURNING id`, [n, `192.0.2.${site}${type.length % 10}`, site, type, require('../../utils/crypto').encrypt('pw')]);
    id.devA = await device('own-device', id.A);
    for (const type of ['router', 'switch', 'wireless_ap']) {
      const d = await device(`${MARK}-${type}`, id.B, type);
      if (type === 'router') id.devB = d;
      await db.query(`INSERT INTO clients (device_id, mac_address, hostname, ip_address, active) VALUES ($1, $2, '${MARK}-client', '192.0.2.200', true)`,
        [d, `02:00:00:00:00:${type.length.toString().padStart(2, '0')}`]);
      await db.query(`INSERT INTO events (device_id, event_time, severity, topic, message) VALUES ($1, NOW(), 'error', 'system', '${MARK}-event')`, [d]);
      await db.query(`INSERT INTO backups (device_id, filename, file_path) VALUES ($1, '${MARK}.rsc', '/nonexistent/b.rsc')`, [d]);
    }
    await db.query(`INSERT INTO ppp_concentrators (device_id, servers) VALUES ($1, '[]'), ($2, '[]')`, [id.devB, id.devA]);
    await db.query(`INSERT INTO ppp_users (device_id, name, service, registered) VALUES ($1, '${MARK}-ppp', 'pppoe', TRUE)`, [id.devB]);
    await db.query(`INSERT INTO ptp_links (station_mac, ap_mac, ap_device_id, station_device_id, first_seen_at) VALUES
      ('02:00:00:00:01:01', '02:00:00:00:01:02', $1, $2, NOW()), ('02:00:00:00:01:03', '02:00:00:00:01:04', $2, NULL, NOW())`, [id.devA, id.devB]);
    await db.query(`INSERT INTO maintenance_windows (name, device_ids, start_at, end_at) VALUES
      ('${MARK}-window', $1, NOW() - INTERVAL '1 hour', NOW() + INTERVAL '1 hour'),
      ('shared-window', $2, NOW() - INTERVAL '1 hour', NOW() + INTERVAL '1 hour'),
      ('everyone-window', '{}', NOW() - INTERVAL '1 hour', NOW() + INTERVAL '1 hour')`, [[id.devB], [id.devA, id.devB]]);
  });

  afterAll(async () => { await db?.pool?.end?.(); });
  beforeEach(() => { currentUser = fleetAdmin(); });

  const create = (body: Record<string, unknown>) => request(app).post('/api/settings/users').send({ password: PASSWORD, ...body });
  const edit = (userId: number, body: Record<string, unknown>) => request(app).put(`/api/settings/users/${userId}`).send(body);

  it.each(['viewer', 'operator'])('creates a %s limited to the chosen sites', async (role) => {
    const res = await create({ username: `new-${role}`, role, site_roles: [{ site_id: id.A, role }] });
    expect(res.status).toBe(201);
    expect(await limitsOf(res.body.id)).toEqual({ [id.A]: role });
  });

  it('refuses to limit an admin, and creates nothing then', async () => {
    const res = await create({ username: 'half-admin', role: 'admin', site_roles: [{ site_id: id.A, role: 'viewer' }] });
    expect(res.status).toBe(400);
    expect(await db.query(`SELECT 1 FROM users WHERE username = 'half-admin'`)).toHaveLength(0);
    expect((await create({ username: 'full-admin', role: 'admin' })).status).toBe(201);
  });

  it('changes the sites and role of an account, and frees one made admin', async () => {
    const { body: u } = await create({ username: 'moves', role: 'viewer', site_roles: [{ site_id: id.A, role: 'viewer' }] });
    // A new password alone leaves the sites as they are.
    expect((await edit(u.id, { password: `${PASSWORD}2` })).status).toBe(200);
    expect(await limitsOf(u.id)).toEqual({ [id.A]: 'viewer' });
    await edit(u.id, { role: 'operator', site_roles: [], group_roles: [{ group_id: id.group, role: 'operator' }] });
    expect(await limitsOf(u.id)).toEqual({ [id.B]: 'operator' });
    expect((await edit(u.id, { role: 'admin' })).status).toBe(200);
    expect(await limitsOf(u.id)).toBeNull();
    expect((await edit(u.id, { site_roles: [{ site_id: id.A, role: 'viewer' }] })).status).toBe(400);
    expect(await limitsOf(u.id)).toBeNull();
    // Back to a viewer with sites, in one step.
    expect((await edit(u.id, { role: 'viewer', site_roles: [{ site_id: id.A, role: 'viewer' }] })).status).toBe(200);
    expect(await limitsOf(u.id)).toEqual({ [id.A]: 'viewer' });
  });

  it('keeps a WhatsApp and an email, both optional, and one email per account', async () => {
    const { body: u } = await create({ username: 'maria', role: 'viewer', whatsapp: '(65) 99999-1234', email: ' maria@example.com ' });
    expect([u.whatsapp, u.email]).toEqual(['5565999991234', 'maria@example.com']);
    expect((await create({ username: 'other', email: 'MARIA@example.com' })).status).toBe(409);
    expect((await create({ username: 'other', email: 'not-an-email' })).status).toBe(400);
    expect((await create({ username: 'other', whatsapp: '123' })).status).toBe(400);
    expect(await db.query(`SELECT 1 FROM users WHERE username = 'other'`)).toHaveLength(0);
    const { body: blank } = await create({ username: 'blank', whatsapp: '', email: '' });
    expect([blank.whatsapp, blank.email]).toEqual([null, null]);
    expect((await edit(blank.id, { email: 'maria@example.com' })).status).toBe(409);
    // Left out stays, blank clears; saving its own address again is fine.
    expect((await edit(u.id, { role: 'operator' })).body).toMatchObject({ whatsapp: '5565999991234', email: 'maria@example.com' });
    expect((await edit(u.id, { whatsapp: '', email: 'maria@example.com' })).body).toMatchObject({ whatsapp: null, email: 'maria@example.com' });
    await db.query(`UPDATE users SET auth_provider = 'oidc' WHERE id = $1`, [u.id]);
    expect((await edit(u.id, { email: 'x@example.com' })).status).toBe(400);
  });

  it('keeps a first and a last name, both optional', async () => {
    const { body: u } = await create({ username: 'ana', first_name: ' Ana  Maria ', last_name: 'Prado' });
    expect([u.first_name, u.last_name]).toEqual(['Ana Maria', 'Prado']);
    // Left out stays, blank clears.
    expect((await edit(u.id, { last_name: '' })).body).toMatchObject({ first_name: 'Ana Maria', last_name: null });
    expect((await edit(u.id, { first_name: 'x'.repeat(61) })).status).toBe(400);
    expect((await edit(u.id, { first_name: 5 })).status).toBe(400);
    expect((await create({ username: 'unnamed' })).body).toMatchObject({ first_name: null, last_name: null });
  });

  it('maintenance windows: only those that cover a device of the account', async () => {
    currentUser = { userId: 9, username: 'v', role: 'viewer', siteRoles: { [id.A]: 'viewer' } };
    const { body } = await request(app).get('/api/maintenance-windows');
    expect((body as { name: string; device_ids: number[] }[]).map((w) => [w.name, w.device_ids]).sort())
      .toEqual([['everyone-window', []], ['shared-window', [id.devA]]]);
  });

  it.each(['viewer', 'operator'])('a %s of one site reads nothing of another, on any page', async (role) => {
    // The probe finds it for an account that does reach the site, so an empty answer means something.
    const seenBy = async () => {
      const found: string[] = [];
      for (const route of reads) {
        const at = route.replace(/:\w+/g, (p) => (p === ':mac' ? '02:00:00:00:00:06' : String(id.devB)));
        for (const url of [at, `${at}?deviceId=${id.devB}`, `${at}?q=zz&search=zz`]) {
          const res = await request(app).get(url).timeout(15_000);
          if ((res.text ?? '').includes(MARK)) found.push(url);
        }
      }
      return found;
    };
    // No router answers here, and none is asked for long.
    jest.spyOn(require('../../services/mikrotik/RouterOSClient').RouterOSClient.prototype, 'connect').mockRejectedValue(new Error('no router here'));
    if (role === 'viewer') {
      const admin = await seenBy();
      for (const p of ['/api/devices', '/api/clients', '/api/events', '/api/ppp', '/api/ptp', '/api/sites', '/api/maintenance-windows']) expect(admin).toContain(p);
    }
    currentUser = { userId: 9, username: 'x', role, siteRoles: { [id.A]: role } };
    expect(await seenBy()).toEqual([]);
  });
});
