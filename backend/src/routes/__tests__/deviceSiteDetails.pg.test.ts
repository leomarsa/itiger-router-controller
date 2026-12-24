/**
 * Where a device is installed and who to call there, saved with the device,
 * against a real Postgres. Runs when PG_E2E_URL names a test database.
 */
let currentUser: Record<string, unknown> = {};
jest.mock('../../middleware/auth', () => {
  const actual = jest.requireActual('../../middleware/auth');
  return {
    ...actual,
    // The account the test names, with the role the real middleware would
    // give it on a request that names no site: its highest.
    requireAuth: (req: { user?: unknown }, _res: unknown, next: () => void) => {
      const user = JSON.parse(JSON.stringify(currentUser)) as { role: string; siteRoles?: Record<string, string> };
      if (user.siteRoles) {
        const roles = Object.values(user.siteRoles);
        user.role = roles.includes('admin') ? 'admin' : roles.includes('operator') ? 'operator' : 'viewer';
      }
      req.user = user;
      next();
    },
  };
});
// No Redis here: every write succeeds (so device write locks are taken) and
// every read finds nothing.
jest.mock('../../config/redis', () => {
  const stub = (): unknown => new Proxy({}, {
    get: (_t, prop) => (prop === 'then' ? undefined : prop === 'status' ? 'ready'
      : () => Promise.resolve(prop === 'set' ? 'OK' : null)),
  });
  return { redis: stub(), limiterRedis: () => stub(), createRedisConnection: () => stub() };
});
jest.mock('../../services/mikrotik/RouterOSClient', () => ({
  RouterOSClient: jest.fn().mockImplementation(() => ({
    connect: jest.fn(async () => undefined),
    disconnect: jest.fn(),
    execute: jest.fn(async (cmd: string) => (cmd.includes('routerboard') ? [{ 'serial-number': 'SER1' }] : [])),
  })),
}));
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

suite('site and contact details of a device', () => {
  /* eslint-disable @typescript-eslint/no-require-imports */
  let db: typeof import('../../config/database');
  let app: express.Express;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mtm-e2e-details-'));
  const login = { ip_address: '192.0.2.1', api_port: 8729, api_username: 'admin', api_password: 'x' };
  const details = {
    location_address: 'Rua A, 10', location_lat: -15.601, location_lng: -56.0974,
    contact_name: 'Maria', contact_whatsapp: '65 99999-1234', contact_email: 'maria@empresa.com.br',
  };
  const stored = { ...details, contact_whatsapp: '5565999991234' };

  beforeAll(async () => {
    const base = new URL(PG!);
    if (!/e2e|test/i.test(base.pathname)) throw new Error('PG_E2E_URL must name a test database');
    const name = 'mtm_e2e_details';
    const admin = new Client({ connectionString: PG });
    await admin.connect();
    await admin.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
    await admin.query(`CREATE DATABASE ${name}`);
    await admin.end();
    base.pathname = `/${name}`;
    process.env.DATABASE_URL = base.toString();
    process.env.SECRETS_DIR = dir;
    process.env.BACKUPS_DIR = path.join(dir, 'backups');
    process.env.ENCRYPTION_KEY = 'e2e-details-key-0123456789abcdef0123456789';
    delete process.env.ENCRYPTION_KEY_PREVIOUS;
    jest.resetModules();
    require('../../utils/secrets').initSecrets();
    db = require('../../config/database');
    await require('../../db/migrate').runMigrations();
    app = express();
    app.use(express.json());
    app.use('/api/devices', require('../devices').default);
    currentUser = { userId: 1, username: 'admin', role: 'admin' };
  });
  afterAll(async () => { await db?.pool?.end?.(); fs.rmSync(dir, { recursive: true, force: true }); });
  beforeEach(async () => { await db.query('DELETE FROM devices'); });

  const add = (body: object) => request(app).post('/api/devices').send({ name: 'r1', ...login, ...body });
  const read = async (id: number) => (await request(app).get(`/api/devices/${id}`)).body;

  it('adds a device without any of them', async () => {
    const r = await add({});
    expect(r.status).toBe(201);
    expect(await read(r.body.id)).toMatchObject({ location_address: null, contact_name: null, contact_whatsapp: null, contact_email: null });
  });

  it('adds, edits one and clears one', async () => {
    const r = await add(details);
    expect(r.status).toBe(201);
    const id = r.body.id as number;
    expect(await read(id)).toMatchObject(stored);
    expect((await request(app).get('/api/devices')).body[0]).toMatchObject(stored);
    const put = await request(app).put(`/api/devices/${id}`).send({ name: 'r1', contact_name: 'João', contact_email: '' });
    expect(put.status).toBe(200);
    expect(await read(id)).toMatchObject({ ...stored, contact_name: 'João', contact_email: null });
    const patch = await request(app).patch(`/api/devices/${id}/location`).send({ rack_name: 'A1' });
    expect(patch.body).toMatchObject({ ...stored, contact_name: 'João', contact_email: null, rack_name: 'A1' });
  });

  it('refuses a mistake without saving anything', async () => {
    const bad = await add({ contact_email: 'maria' });
    expect(bad.status).toBe(400);
    expect((await db.query('SELECT id FROM devices')).length).toBe(0);
    const id = (await add(details)).body.id as number;
    expect((await request(app).put(`/api/devices/${id}`).send({ name: 'x', contact_whatsapp: '12' })).status).toBe(400);
    expect((await request(app).patch(`/api/devices/${id}/location`).send({ location_lat: 1 })).status).toBe(400);
    expect(await read(id)).toMatchObject({ ...stored, name: 'r1' });
  });

  it('keeps them when the same device is added again without them', async () => {
    const id = (await add(details)).body.id as number;
    const again = await add({ force_replace_existing_by_serial: true, contact_name: 'João' });
    expect(again.body.id).toBe(id);
    expect(await read(id)).toMatchObject({ ...stored, contact_name: 'João' });
  });
});
