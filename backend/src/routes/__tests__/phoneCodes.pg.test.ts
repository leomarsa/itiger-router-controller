/**
 * Codes on the phone at sign-in and password recovery, against a real Postgres
 * and a stand-in Infobip. Redis here refuses every call, as in authState.
 * Runs when PG_E2E_URL names a test database.
 */
jest.mock('../../config/redis', () => {
  const down = (): unknown => new Proxy({}, {
    get: (_t, prop) => (prop === 'then' ? undefined : prop === 'status' ? 'end' : () => Promise.reject(new Error('ECONNREFUSED'))),
  });
  return { redis: down(), limiterRedis: () => down(), createRedisConnection: () => down() };
});
jest.mock('../../utils/alertTarget', () => ({ resolveAlertTarget: async () => '127.0.0.1' }));
jest.mock('../../config/influxdb', () => ({ getQueryApi: jest.fn(), getWriteApi: jest.fn(), bucket: 'test' }));

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { Client } from 'pg';
import request from 'supertest';
import express from 'express';
import bcrypt from 'bcryptjs';
import { answerQuestion, solveChallenge } from '../../test/solveChallenge';
import { FakeEvolution } from '../../services/whatsapp/__tests__/fakeEvolution';
import { FakeInfobip } from '../../services/sms/__tests__/fakeInfobip';

const PG = process.env.PG_E2E_URL;
const suite = PG ? describe : describe.skip;
jest.setTimeout(120_000);

suite('codes on the phone', () => {
  /* eslint-disable @typescript-eslint/no-require-imports */
  let db: typeof import('../../config/database');
  let app: express.Express;
  const sms = new FakeInfobip();
  const evo = new FakeEvolution();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mtm-e2e-codes-'));
  const PHONE = '5565999991234';
  const PASSWORD = 'Correct-Horse-9';
  let hash = '';
  let ip = 0;
  const ids = new Map<string, number>();

  const post = (url: string, body: object, token?: string) => {
    const r = request(app).post(url).set('X-Forwarded-For', `198.51.100.${(ip++ % 250) + 1}`);
    return (token ? r.set('Authorization', `Bearer ${token}`) : r).send(body);
  };
  const proof = async (username: string) => ({
    challenge: solveChallenge((await post('/api/auth/login-challenge', { username })).body),
    question: answerQuestion((await request(app).get('/api/auth/login-question').set('X-Forwarded-For', `203.0.113.${(ip++ % 250) + 1}`)).body),
  });
  const login = async (username: string, password = PASSWORD) => post('/api/auth/login', { username, password, ...(await proof(username)) });
  const add = async (username: string, columns: Record<string, unknown> = {}, role = 'viewer') => {
    const c: Record<string, unknown> = { username, password_hash: hash, role, ...columns };
    const keys = Object.keys(c);
    const [row] = await db.query<{ id: number }>(
      `INSERT INTO users (${keys.join(',')}) VALUES (${keys.map((_, i) => `$${i + 1}`).join(',')}) RETURNING id`, Object.values(c));
    ids.set(username, row.id);
  };
  const phone = (code_use: string) => ({ code_phone: PHONE, code_channel: 'sms', code_use });
  /** As if every code so far had been sent two minutes earlier. */
  const later = () => db.query(`UPDATE phone_codes SET created_at = created_at - INTERVAL '2 minutes'`);
  const settled = () => new Promise((done) => { setTimeout(done, 300); });
  const recover = async (username: string) => { const r = await post('/api/auth/recover/start', { username, ...(await proof(username)) }); await settled(); return r; };

  beforeAll(async () => {
    const base = new URL(PG!);
    if (!/e2e|test/i.test(base.pathname)) throw new Error('PG_E2E_URL must name a test database');
    const name = 'mtm_e2e_phone_codes';
    const admin = new Client({ connectionString: PG });
    await admin.connect();
    await admin.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
    await admin.query(`CREATE DATABASE ${name}`);
    await admin.end();
    base.pathname = `/${name}`;
    process.env.DATABASE_URL = base.toString();
    process.env.SECRETS_DIR = dir;
    process.env.ENCRYPTION_KEY = 'e2e-phone-codes-key-0123456789abcdef01234';
    delete process.env.ENCRYPTION_KEY_PREVIOUS;
    jest.resetModules();
    require('../../utils/secrets').initSecrets();
    db = require('../../config/database');
    await require('../../db/migrate').runMigrations();
    smsUrl = await sms.listen();
    await require('../../services/sms/config').saveSmsConfig({ base_url: smsUrl, api_key: 'key-1', sender: 'ServiceSMS', daily_limit: 100 });
    app = express();
    app.set('trust proxy', true);
    app.use(express.json());
    app.use('/api/auth', require('../auth').default);
    app.use('/api/auth', require('../phoneCodes').default);
    app.use('/api/sms', require('../sms').default);
    app.use('/api/settings', require('../settings').default);
    hash = await bcrypt.hash(PASSWORD, 4);
  });
  const recheck = () => (require('../../services/codeStatus') as typeof import('../../services/codeStatus')).forgetCodeStatus();
  const setSms = async (base_url: string, daily_limit = 100) => {
    await require('../../services/sms/config').saveSmsConfig({ base_url, api_key: 'key-1', sender: 'ServiceSMS', daily_limit });
    recheck();
  };
  let smsUrl = '';
  beforeEach(() => {
    recheck(); sms.sent = []; sms.status = { groupId: 1, name: 'PENDING_ACCEPTED' }; sms.http = 200; });
  afterAll(async () => { await sms.close(); await evo.close(); await db?.pool?.end?.(); });

  it('saves a phone only once the code sent to it comes back', async () => {
    await add('ana');
    const { token } = (await login('ana')).body;
    const start = { phone: '65 99999-1234', channel: 'sms' };
    expect((await post('/api/auth/phone/start', { ...start, password: 'wrong' }, token)).body.code).toBe('credential_rejected');
    expect(sms.sent).toHaveLength(0);
    expect((await post('/api/auth/phone/start', { ...start, channel: 'whatsapp', password: PASSWORD }, token)).status).toBe(400);
    expect((await post('/api/auth/phone/start', { ...start, password: PASSWORD }, token)).status).toBe(200);
    expect(sms.sent[0].to).toBe(PHONE);
    const wrong = sms.code() === '000000' ? '000001' : '000000';
    expect((await post('/api/auth/phone/confirm', { code: wrong, use: '2fa' }, token)).status).toBe(400);
    const me = () => request(app).get('/api/auth/phone').set('Authorization', `Bearer ${token}`);
    expect((await me()).body.phone).toBeNull();
    expect((await post('/api/auth/phone/confirm', { code: sms.code(), use: '2fa' }, token)).status).toBe(200);
    expect((await me()).body).toEqual({ phone: PHONE, channel: 'sms', use: '2fa', channels: { sms: true, whatsapp: false } });
    expect((await post('/api/auth/phone/confirm', { code: sms.code(), use: 'recovery' }, token)).status).toBe(400);
  });

  it('asks for the code after the password, and takes it once', async () => {
    const step1 = await login('ana');
    expect(step1.body).toMatchObject({ requires_code: true, code_channel: 'sms', code_phone: '1234', code_error: null });
    expect(step1.body.token).toBeUndefined();
    const { code_token } = step1.body;
    expect((await request(app).get('/api/auth/me').set('Authorization', `Bearer ${code_token}`)).status).toBe(401);
    expect((await post('/api/auth/totp/verify', { totp_token: code_token, code: sms.code() })).status).toBe(401);
    const code = sms.code();
    const step2 = await post('/api/auth/code/verify', { code_token, code });
    expect(step2.body.token).toEqual(expect.any(String));
    expect((await post('/api/auth/code/verify', { code_token, code })).status).toBe(401);
    await db.query(`UPDATE users SET totp_failures = 0 WHERE username = 'ana'`);
  });

  it('takes five guesses at a code, then not even the right one', async () => {
    await add('bia', phone('2fa'));
    const { code_token } = (await login('bia')).body;
    const code = sms.code();
    const wrong = code === '111111' ? '222222' : '111111';
    const tries = await Promise.all(Array.from({ length: 8 }, () => post('/api/auth/code/verify', { code_token, code: wrong })));
    expect(tries.every((t) => t.status === 401 || t.status === 429)).toBe(true);
    expect((await post('/api/auth/code/verify', { code_token, code })).status).toBe(429);
    await db.query(`UPDATE users SET totp_failures = 0, totp_failures_until = NULL WHERE username = 'bia'`);
    expect((await post('/api/auth/code/verify', { code_token, code })).status).toBe(401);
  });

  it('ends a waiting sign-in when the phone changes', async () => {
    await add('caio', phone('2fa'));
    const { code_token } = (await login('caio')).body;
    await db.query(`UPDATE users SET code_phone = '5565988887777' WHERE username = 'caio'`);
    expect((await post('/api/auth/code/verify', { code_token, code: sms.code() })).body.code).toBe('login_expired');
  });

  it('sends one code a minute, and says so when it cannot send', async () => {
    await add('davi', phone('2fa'));
    await login('davi');
    await login('davi');
    expect(sms.sent).toHaveLength(1);
    await later();
    sms.status = { groupId: 5, name: 'REJECTED_NOT_ENOUGH_CREDITS' };
    expect((await login('davi')).body).toMatchObject({ requires_code: true, code_error: 'A conta Infobip está sem créditos.' });
    sms.status = { groupId: 1, name: 'PENDING_ACCEPTED' };
    const again = await login('davi');
    expect(again.body.code_error).toBeNull();
    expect(sms.sent).toHaveLength(3);
  });

  it('answers a recovery alike for every account, and texts only the one that can', async () => {
    await add('eva', phone('recovery'));
    await add('sso', { ...phone('recovery'), password_hash: null, auth_provider: 'oidc' });
    for (const u of ['nobody', 'ana', 'sso']) expect([(await recover(u)).status, sms.sent.length]).toEqual([200, 0]);
    const r = await recover('eva');
    expect([r.status, r.body, sms.sent.length]).toEqual([200, { ok: true }, 1]);
    const bad = async (username: string) => (await post('/api/auth/recover/finish', { username, code: 'abcdef', password: 'New-Horse-10' }));
    expect((await bad('nobody')).body).toEqual((await bad('eva')).body);
  });

  it('needs the robot check to start a recovery', async () => {
    expect((await post('/api/auth/recover/start', { username: 'eva' })).body.code).toBe('challenge_failed');
    const { challenge } = await proof('eva');
    expect((await post('/api/auth/recover/start', { username: 'eva', challenge })).body.code).toBe('question_expired');
  });

  it('changes the password with the code, ends the open sessions, and does not sign in', async () => {
    const { token } = (await login('eva')).body;
    await later();
    await recover('eva');
    const code = sms.code();
    expect((await post('/api/auth/recover/finish', { username: 'eva', code, password: 'short' })).status).toBe(400);
    const done = await post('/api/auth/recover/finish', { username: 'eva', code, password: 'New-Horse-10' });
    expect([done.status, done.body]).toEqual([200, { ok: true }]);
    expect((await request(app).get('/api/auth/me').set('Authorization', `Bearer ${token}`)).status).toBe(401);
    expect((await login('eva')).status).toBe(401);
    expect((await login('eva', 'New-Horse-10')).body.token).toEqual(expect.any(String));
    expect((await post('/api/auth/recover/finish', { username: 'eva', code, password: 'Other-Horse-11' })).status).toBe(400);
  });

  it('keeps the second factor after a recovery', async () => {
    await add('gil', { ...phone('recovery'), totp_enabled: true, totp_secret: 'JBSWY3DPEHPK3PXP' });
    await recover('gil');
    expect((await post('/api/auth/recover/finish', { username: 'gil', code: sms.code(), password: 'New-Horse-10' })).status).toBe(200);
    expect((await login('gil', 'New-Horse-10')).body.requires_totp).toBe(true);
  });

  it('stops after three recovery codes in an hour', async () => {
    await add('hugo', phone('recovery'));
    for (let i = 0; i < 5; i++) { await recover('hugo'); await later(); }
    expect(sms.sent).toHaveLength(3);
  });

  it('keeps the phone out of recovery while it is the second factor, and the other way round', async () => {
    const { token } = await require('../../utils/sessionResponse').sessionResponse({ id: ids.get('gil'), username: 'gil', role: 'viewer', session_version: 1 });
    expect((await post('/api/auth/phone/use', { password: 'New-Horse-10', use: '2fa' }, token)).body.error).toMatch(/aplicativo autenticador/);
  });

  it('lets an admin clear a lost second factor, but not their own', async () => {
    await add('root', {}, 'admin');
    const { token } = (await login('root')).body;
    expect((await post(`/api/settings/users/${ids.get('root')}/clear-second-factor`, {}, token)).status).toBe(400);
    expect((await request(app).delete('/api/sms').set('Authorization', `Bearer ${token}`)).status).toBe(409);
    expect((await post(`/api/settings/users/${ids.get('caio')}/clear-second-factor`, {}, token)).status).toBe(200);
    expect((await login('caio')).body.token).toEqual(expect.any(String));
  });

  it('never shows the key, the code or the whole number', async () => {
    const { token } = (await login('root')).body;
    const get = (url: string) => request(app).get(url).set('Authorization', `Bearer ${token}`);
    const all = [(await get('/api/sms')).text, (await get('/api/sms/messages')).text, (await get('/api/settings')).text].join();
    expect(all).not.toMatch(/key-1|api_key_encrypted/);
    expect(all).not.toContain(PHONE);
    const [{ dump }] = await db.query<{ dump: string }>(`SELECT json_agg(m)::text AS dump FROM (SELECT kind, phone, last_error FROM sms_messages) m`);
    expect(dump).not.toMatch(/\b\d{6}\b/);
    const [{ value }] = await db.query<{ value: string }>(`SELECT value::text FROM app_settings WHERE key = 'sms_infobip'`);
    expect(value).not.toContain('key-1');
  });

  it('counts its key among the encrypted values', async () => {
    const { encryptionStatus } = require('../../services/encryptedData') as typeof import('../../services/encryptedData');
    expect((await encryptionStatus(false)).find((l) => l.location === 'SMS API key')).toEqual({ location: 'SMS API key', current: 1, old: 0, unreadable: 0 });
  });

  it('offers nothing while offline, says so, and lets a backup code in once', async () => {
    const status = async () => (await request(app).get('/api/auth/code-status')).body;
    expect(await status()).toEqual({ configured: true, online: true });
    await add('lia');
    const { token } = (await login('lia')).body;
    await post('/api/auth/phone/start', { phone: PHONE, channel: 'sms', password: PASSWORD }, token);
    const { backup_codes } = (await post('/api/auth/phone/confirm', { code: sms.code(), use: '2fa' }, token)).body;
    expect(backup_codes).toHaveLength(8);
    sms.sent = [];
    await setSms('http://127.0.0.1:1');
    try {
      expect(await status()).toEqual({ configured: true, online: false });
      const answers = [await recover('hugo'), await recover('nobody')];
      expect(answers.map((r) => [r.status, r.body.code])).toEqual([[503, 'offline'], [503, 'offline']]);
      const { body } = await login('lia');
      expect(body).toMatchObject({ requires_code: true, code_error: expect.stringContaining('offline') });
      expect((await login('root')).body.token).toEqual(expect.any(String));
      const verify = (code: string, code_token = body.code_token) => post('/api/auth/code/verify', { code_token, code });
      expect((await verify('AAAA-BBBB-CCCC')).status).toBe(401);
      expect((await verify(backup_codes[0].toLowerCase())).body.token).toEqual(expect.any(String));
      expect((await verify(backup_codes[0])).status).toBe(401);
      expect((await verify(backup_codes[1])).status).toBe(200);
    } finally {
      await setSms(smsUrl);
    }
    expect(sms.sent).toHaveLength(0);
    const [{ dump }] = await db.query<{ dump: string }>(`SELECT backup_codes::text AS dump FROM users WHERE username = 'lia'`);
    expect(dump).not.toContain(backup_codes[2].replace(/-/g, ''));
  });

  it('sends by WhatsApp too, keeping the code out of its record', async () => {
    const { whatsAppService } = require('../../services/whatsapp/WhatsAppService') as typeof import('../../services/whatsapp/WhatsAppService');
    await whatsAppService.save({ server_url: await evo.listen(), instance: 'itiger', api_key: 'key-1', recipients: [], templates: {} }, false);
    await add('ivo', phone('2fa'));
    sms.http = 500;
    const { body } = await login('ivo');
    expect(body).toMatchObject({ code_channels: { sms: true, whatsapp: true }, code_error: 'A Infobip respondeu com erro HTTP 500.' });
    expect((await post('/api/auth/code/send', { code_token: body.code_token, channel: 'whatsapp' })).status).toBe(200);
    expect(evo.sent[0].number).toBe(PHONE);
    const code = /\b\d{6}\b/.exec(evo.sent[0].text)![0];
    expect((await post('/api/auth/code/verify', { code_token: body.code_token, code })).body.token).toEqual(expect.any(String));
    expect(await db.query(`SELECT 1 FROM whatsapp_messages`)).toHaveLength(0);
  });

  it('holds the daily limit', async () => {
    await setSms(smsUrl, 1);
    await later();
    expect((await login('davi')).body.code_error).toBe('O limite diário de SMS foi atingido.');
  });
});
