/**
 * The guests' plans against a real database: what is kept, where each one is
 * sold, in which order, and who may set the prices.
 * Runs when PG_E2E_URL names a test database; skipped otherwise.
 */
let currentUser: Record<string, unknown> = {};
jest.mock('../../middleware/auth', () => ({
  ...jest.requireActual('../../middleware/auth'),
  requireAuth: (req: { user?: unknown }, _s: unknown, next: () => void) => { req.user = { ...currentUser }; next(); },
}));

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { Client } from 'pg';
import express from 'express';
import request from 'supertest';

const PG = process.env.PG_E2E_URL;
const suite = PG ? describe : describe.skip;
jest.setTimeout(120_000);

const DAY = { name: 'Um dia', price_cents: 500, minutes: 1440, down_mbps: 10, up_mbps: 5, use_within_minutes: null, max_devices: 1, active: true, all_routers: true, device_ids: [] as number[] };

suite('hotspot plans', () => {
  /* eslint-disable @typescript-eslint/no-require-imports */
  let db: typeof import('../../config/database');
  let app: express.Express;
  let marked: number;
  let production: number;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mtm-e2e-plans-'));
  const save = (body: object, id?: number) => (id ? request(app).put(`/g/${id}`) : request(app).post('/g')).send(body);

  beforeAll(async () => {
    const url = new URL(PG!);
    if (!/e2e|test/i.test(url.pathname)) throw new Error('PG_E2E_URL must name a test database');
    const admin = new Client({ connectionString: PG });
    await admin.connect();
    await admin.query(`DROP DATABASE IF EXISTS mtm_e2e_plans WITH (FORCE)`);
    await admin.query(`CREATE DATABASE mtm_e2e_plans`);
    await admin.end();
    url.pathname = '/mtm_e2e_plans';
    process.env.DATABASE_URL = url.toString();
    process.env.SECRETS_DIR = dir;
    jest.resetModules();
    require('../../utils/secrets').initSecrets();
    db = require('../../config/database');
    await require('../../db/migrate').runMigrations();
    app = express();
    app.use(express.json());
    app.use('/g', require('../hotspotPlans').default);
    app.use(require('../../middleware/errorHandler').errorHandler);
  });
  afterAll(async () => { await db?.pool.end(); fs.rmSync(dir, { recursive: true, force: true }); });
  beforeEach(async () => {
    currentUser = { userId: 1, username: 'ana', role: 'admin' };
    await db.query(`DELETE FROM hotspot_plans`);
    await db.query(`DELETE FROM devices`);
    const device = async (name: string, ip: string, hotspot: boolean) => (await db.queryOne<{ id: number }>(
      `INSERT INTO devices (name, ip_address, api_username, api_password_encrypted, hotspot_enabled) VALUES ($1, $2, 'x', 'x', $3) RETURNING id`, [name, ip, hotspot]))!.id;
    marked = await device('praça', '198.51.100.1', true);
    production = await device('produção', '198.51.100.2', false);
  });

  const list = async () => (await request(app).get('/g')).body as (typeof DAY & { id: number })[];

  it('keeps a plan, and changes where it is sold', async () => {
    const r = await save({ ...DAY, name: '  Um   dia ' });
    expect([r.status, r.body]).toEqual([201, { id: r.body.id, ...DAY }]);
    const one = { ...DAY, price_cents: 750, down_mbps: null, up_mbps: null, all_routers: false, device_ids: [marked, marked] };
    expect((await save(one, r.body.id)).body).toEqual({ ...one, id: r.body.id, device_ids: [marked] });
    // Everywhere again: the old choice isn't kept behind it.
    expect((await save({ ...DAY, device_ids: [marked] }, r.body.id)).body.device_ids).toEqual([]);
    expect((await request(app).delete(`/g/${r.body.id}`)).body).toEqual({ ok: true });
    expect((await request(app).delete(`/g/${r.body.id}`)).status).toBe(404);
    expect((await save(DAY, r.body.id)).status).toBe(404);
  });

  it('is never sold on a router that is not marked for it', async () => {
    const { id } = (await save(DAY)).body;
    const r = await save({ ...DAY, price_cents: 1, all_routers: false, device_ids: [marked, production] }, id);
    expect([r.status, r.body.error]).toEqual([400, expect.stringMatching('não está mais liberado')]);
    // Nothing of a refused change stays.
    expect(await list()).toEqual([{ id, ...DAY }]);
  });

  it('refuses what makes no sense', async () => {
    for (const [change, error] of [
      [{ name: 'x' }, /2 a 40/], [{ price_cents: 0 }, /O valor/], [{ price_cents: 5.5 }, /O valor/], [{ price_cents: '500' }, /O valor/], [{ minutes: 4 }, /A duração/],
      [{ minutes: 1e9 }, /A duração/], [{ down_mbps: 0 }, /A velocidade/], [{ up_mbps: null }, /as duas/], [{ max_devices: 11 }, /1 a 10/], [{ use_within_minutes: 60 }, /O prazo para usar/], [{ use_within_minutes: '2880' }, /O prazo para usar/], [{ active: 'sim' }, /Preencha/],
      [{ all_routers: false }, /ao menos um/], [{ all_routers: false, device_ids: ['1'] }, /na lista/],
    ] as const) {
      const r = await save({ ...DAY, ...change });
      expect([r.status, r.body.error]).toEqual([400, expect.stringMatching(error)]);
    }
    await save(DAY);
    expect((await save({ ...DAY, name: 'UM DIA' })).body.error).toMatch('Já existe');
  });

  it('keeps the order guests will see', async () => {
    const ids: number[] = [];
    for (const name of ['Uma hora', 'Um dia', 'Uma semana']) ids.push((await save({ ...DAY, name })).body.id);
    expect((await list()).map((p) => p.id)).toEqual(ids);
    const wanted = [ids[2], ids[0], ids[1]];
    expect((await request(app).post('/g/order').send({ ids: wanted })).body.map((p: { id: number }) => p.id)).toEqual(wanted);
    expect((await list()).map((p) => p.id)).toEqual(wanted);
    expect((await request(app).post('/g/order').send({ ids: ['x'] })).status).toBe(400);
  });

  it('offers a first table only on an empty list', async () => {
    await db.query(`DELETE FROM hotspot_plans`);
    const r = await request(app).post('/g/starter');
    expect(r.body.map((p: { name: string; price_cents: number; active: boolean; use_within_minutes: number | null }) => [p.name, p.price_cents, p.active, p.use_within_minutes]))
      .toEqual([['Uma hora', 300, true, 1440], ['Um dia', 800, true, null], ['Uma semana', 2990, true, null], ['Evento, dois dias', 1500, false, null]]);
    expect((await request(app).post('/g/starter')).status).toBe(400);
  });

  it('is for fleet administrators only', async () => {
    const { id } = (await save(DAY)).body;
    for (const user of [{ role: 'operator' }, { role: 'admin', siteRoles: { 1: 'admin' } }]) {
      currentUser = { userId: 2, username: 'bia', ...user };
      const all = await Promise.all([request(app).get('/g'), save(DAY), save(DAY, id), request(app).post('/g/order').send({ ids: [id] }), request(app).delete(`/g/${id}`)]);
      expect(all.map((r) => r.status)).toEqual([403, 403, 403, 403, 403]);
    }
  });
});
