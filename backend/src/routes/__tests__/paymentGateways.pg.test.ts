/**
 * The payment accounts against a real database and pretend gateways: who may
 * see them, where a key is sent, and that it never comes back.
 * Runs when PG_E2E_URL names a test database; skipped otherwise.
 */
let currentUser: Record<string, unknown> = {};
const pass = (_q: unknown, _s: unknown, next: () => void) => next();
jest.mock('../../middleware/auth', () => ({
  ...jest.requireActual('../../middleware/auth'),
  requireAuth: (req: { user?: unknown }, _s: unknown, next: () => void) => { req.user = { ...currentUser }; next(); },
}));
jest.mock('../../middleware/rateLimitRedis', () => ({ rateLimitRedis: () => pass }));

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { Client } from 'pg';
import express from 'express';
import request from 'supertest';

const PG = process.env.PG_E2E_URL;
const suite = PG ? describe : describe.skip;
jest.setTimeout(120_000);

const MASK = '••••••••';
const MP = { name: 'Conta principal', provider: 'mercadopago', test: true, key: 'APP_USR-secret-1', webhook_secret: 'hook-secret' };

suite('payment gateways', () => {
  /* eslint-disable @typescript-eslint/no-require-imports */
  let db: typeof import('../../config/database');
  let app: express.Express;
  let answer: (url: string) => { status: number; body?: unknown };
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mtm-e2e-pay-'));
  const realFetch = global.fetch;
  const calls = jest.fn();
  const save = (body: object, id?: number) => (id ? request(app).put(`/g/${id}`) : request(app).post('/g')).send(body);

  beforeAll(async () => {
    const url = new URL(PG!);
    if (!/e2e|test/i.test(url.pathname)) throw new Error('PG_E2E_URL must name a test database');
    const admin = new Client({ connectionString: PG });
    await admin.connect();
    await admin.query(`DROP DATABASE IF EXISTS mtm_e2e_pay WITH (FORCE)`);
    await admin.query(`CREATE DATABASE mtm_e2e_pay`);
    await admin.end();
    url.pathname = '/mtm_e2e_pay';
    process.env.DATABASE_URL = url.toString();
    process.env.SECRETS_DIR = dir;
    jest.resetModules();
    require('../../utils/secrets').initSecrets();
    db = require('../../config/database');
    await require('../../db/migrate').runMigrations();
    app = express();
    app.use(express.json());
    app.use('/g', require('../paymentGateways').default);
    app.use(require('../../middleware/errorHandler').errorHandler);
    global.fetch = (async (url: string, init: RequestInit) => {
      calls(url, init.headers, init.redirect);
      const { status, body } = answer(url);
      return new Response(JSON.stringify(body ?? {}), { status });
    }) as typeof fetch;
  });
  afterAll(async () => { global.fetch = realFetch; await db?.pool.end(); fs.rmSync(dir, { recursive: true, force: true }); });
  beforeEach(async () => {
    currentUser = { userId: 1, username: 'ana', role: 'admin' };
    answer = () => ({ status: 200, body: { id: 123, nickname: 'POUSADA' } });
    calls.mockClear();
    await db.query(`DELETE FROM payment_gateways`);
  });

  it('keeps the key encrypted, and never sends it back', async () => {
    const r = await save(MP);
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ name: 'Conta principal', key: MASK, webhook_secret: MASK, account: 'POUSADA · 123', check_error: null });
    expect(calls).toHaveBeenCalledWith('https://api.mercadopago.com/users/me', expect.objectContaining({ Authorization: 'Bearer APP_USR-secret-1' }), 'error');
    const all = JSON.stringify([r.body, (await request(app).get('/g')).body, await db.query(`SELECT * FROM payment_gateways`)]);
    expect(all).not.toMatch(/APP_USR|hook-secret/);
  });

  it('marks a test user as a test, whatever was chosen', async () => {
    answer = () => ({ status: 200, body: { id: 9, nickname: 'TESTUSER123' } });
    const r = await save({ ...MP, test: false });
    expect(r.body).toMatchObject({ test: true, account: 'TESTUSER123 · 9' });
    expect(r.body.check_error).toMatch(/usuário de teste/);
    answer = () => ({ status: 200, body: { id: 123, nickname: 'POUSADA' } });
    expect((await save({ ...MP, test: false, name: 'Real' })).body).toMatchObject({ test: false, check_error: null });
  });

  it('renames without the key, and asks for it again when it would go somewhere else', async () => {
    const { id } = (await save(MP)).body;
    calls.mockClear();
    expect((await save({ ...MP, name: 'Outra', key: MASK, webhook_secret: MASK }, id)).body).toMatchObject({ name: 'Outra', webhook_secret: MASK });
    expect(calls.mock.calls[0][1]).toMatchObject({ Authorization: 'Bearer APP_USR-secret-1' });
    calls.mockClear();
    for (const change of [{ provider: 'asaas' }, { test: false }]) {
      const r = await save({ ...MP, ...change, key: MASK, webhook_secret: MASK }, id);
      expect([r.status, r.body.error]).toEqual([400, 'O gateway ou o ambiente mudou. Digite a chave de novo.']);
    }
    expect(calls).not.toHaveBeenCalled();
    expect((await save({ ...MP, key: MASK, webhook_secret: '' }, id)).body.webhook_secret).toBe('');
  });

  it('sends each key only to its own gateway and environment', async () => {
    const seen = async (body: object) => { calls.mockClear(); await save(body); return calls.mock.calls.map(([url]) => new URL(url).host); };
    answer = () => ({ status: 404 });
    expect(await seen({ name: 'pb teste', provider: 'pagbank', test: true, key: 'k' })).toEqual(['sandbox.api.pagseguro.com']);
    expect(await seen({ name: 'pb', provider: 'pagbank', test: false, key: 'k' })).toEqual(['api.pagseguro.com']);
    answer = () => ({ status: 200, body: { companyName: 'Pousada Exemplo' } });
    expect(await seen({ name: 'as teste', provider: 'asaas', test: true, key: '$aact_hmlg_k' })).toEqual(Array(2).fill('api-sandbox.asaas.com'));
    expect(await seen({ name: 'as', provider: 'asaas', test: false, key: '$aact_prod_k' })).toEqual(Array(2).fill('api.asaas.com'));
    const rows = (await request(app).get('/g')).body as { name: string; account: string | null; check_error: string | null }[];
    expect(rows.map((r) => [r.name, r.account, r.check_error])).toEqual([
      ['as', 'Pousada Exemplo', null], ['as teste', 'Pousada Exemplo', null], ['pb', null, null], ['pb teste', null, null]]);
  });

  it('refuses what is wrong before calling anyone', async () => {
    for (const [body, error] of [
      [{ ...MP, name: 'x' }, /2 a 80/], [{ ...MP, provider: 'toString' }, /Escolha o gateway/], [{ ...MP, test: 'yes' }, /Escolha o ambiente/],
      [{ ...MP, key: '' }, /Informe a chave/], [{ ...MP, key: 'a\r\nX: y' }, /inválido/],
      [{ ...MP, provider: 'asaas', test: false, key: '$aact_hmlg_k' }, /é de teste/], [{ ...MP, provider: 'asaas', key: '$aact_prod_k' }, /é de produção/],
    ] as const) {
      const r = await save(body);
      expect(r.status).toBe(400);
      expect(r.body.error).toMatch(error);
    }
    expect(calls).not.toHaveBeenCalled();
    await save(MP);
    expect((await save({ ...MP, name: 'conta PRINCIPAL' })).body.error).toMatch('Já existe');
  });

  it('keeps a key that does not work yet, with the reason, and tests it again', async () => {
    answer = () => ({ status: 401, body: { message: 'raw gateway text' } });
    const r = await save(MP);
    expect(r.body.check_error).toMatch(/^Mercado Pago: a chave foi recusada/);
    answer = () => ({ status: 200, body: { id: 9 } });
    expect((await request(app).post(`/g/${r.body.id}/test`)).body).toMatchObject({ account: '9', check_error: null });
    expect((await request(app).delete(`/g/${r.body.id}`)).body).toEqual({ ok: true });
    expect((await request(app).post(`/g/${r.body.id}/test`)).status).toBe(404);
    expect((await request(app).delete(`/g/${r.body.id}`)).status).toBe(404);
  });

  it('is for fleet administrators only, reading included', async () => {
    const { id } = (await save(MP)).body;
    calls.mockClear();
    for (const user of [{ role: 'operator' }, { role: 'viewer' }]) {
      currentUser = { userId: 2, username: 'bia', ...user };
      const all = await Promise.all([request(app).get('/g'), save(MP), save(MP, id), request(app).post(`/g/${id}/test`), request(app).delete(`/g/${id}`)]);
      expect(all.map((r) => r.status)).toEqual([403, 403, 403, 403, 403]);
    }
    expect(calls).not.toHaveBeenCalled();
  });
});
