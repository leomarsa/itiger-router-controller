/**
 * The WhatsApp queue against a real database and a stand-in Evolution API.
 * Runs when PG_E2E_URL names a test database; skipped otherwise.
 */
jest.mock('../../../utils/alertTarget', () => ({ resolveAlertTarget: async () => '127.0.0.1' }));
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { Client } from 'pg';
import { FakeEvolution } from './fakeEvolution';

const PG = process.env.PG_E2E_URL;
const suite = PG ? describe : describe.skip;
jest.setTimeout(120_000);

suite('WhatsApp queue', () => {
  /* eslint-disable @typescript-eslint/no-require-imports */
  let db: typeof import('../../../config/database');
  let service: import('../WhatsAppService').WhatsAppService;
  let alerts: import('../../AlertService').AlertService;
  let config: import('../config').WhatsAppConfig;
  const evo = new FakeEvolution();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mtm-e2e-whatsapp-'));

  const rows = () => db.query<{ number: string; status: string; attempts: number; last_error: string | null; waiting: boolean }>(
    `SELECT number, status, attempts, last_error, next_attempt_at > NOW() AS waiting FROM whatsapp_messages ORDER BY id`);
  const makeDue = () => db.query(`UPDATE whatsapp_messages SET next_attempt_at = NOW()`);

  beforeAll(async () => {
    const base = new URL(PG!);
    if (!/e2e|test/i.test(base.pathname)) throw new Error('PG_E2E_URL must name a test database');
    const name = 'mtm_e2e_whatsapp';
    const admin = new Client({ connectionString: PG });
    await admin.connect();
    await admin.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
    await admin.query(`CREATE DATABASE ${name}`);
    await admin.end();
    base.pathname = `/${name}`;
    process.env.DATABASE_URL = base.toString();
    process.env.SECRETS_DIR = dir;
    process.env.ENCRYPTION_KEY = 'e2e-whatsapp-key-0123456789abcdef0123456789';
    delete process.env.ENCRYPTION_KEY_PREVIOUS;
    jest.resetModules();
    require('../../../utils/secrets').initSecrets();
    db = require('../../../config/database');
    const { runMigrations } = require('../../../db/migrate');
    await runMigrations();
    await runMigrations(); // an update runs them again
    const module = require('../WhatsAppService');
    service = new module.WhatsAppService(0);
    // The tests send when they say so.
    service.kick = () => {};
    module.whatsAppService.kick = () => {};
    alerts = require('../../AlertService').alertService;
    config = {
      server_url: await evo.listen(), instance: 'itiger', api_key: 'key-1', templates: {},
      recipients: [
        { name: 'Ana', number: '5565999991234', enabled: true, site_ids: null },
        { name: 'Bia', number: '5565988884321', enabled: true, site_ids: null },
        { name: 'Caio', number: '5565977774321', enabled: false, site_ids: null },
      ],
    };
    await alerts.upsertRule('device_offline', { enabled: true, cooldown_min: 0 });
  });
  afterAll(async () => {
    await evo.close();
    await db?.pool.end();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  beforeEach(async () => {
    evo.state = 'open'; evo.failWith = null; evo.sent = [];
    await db.query(`DELETE FROM whatsapp_messages`);
    await service.save(config, true);
  });

  it('stores the key encrypted, and one channel however often it is saved', async () => {
    const saved = await db.query<{ config: { api_key: string } }>(`SELECT config FROM alert_channels WHERE type = 'evolution'`);
    expect(saved).toHaveLength(1);
    expect(saved[0].config.api_key).toMatch(/^enc:/);
    expect((await service.channel())?.config.api_key).toBe('key-1');
  });

  it('carries an alert to every recipient, only when its rule uses WhatsApp', async () => {
    await alerts.dispatch('device_offline', 'RB is offline: timeout', { deviceName: 'RB' });
    await service.sendDue();
    expect(evo.sent.map((s) => s.number)).toEqual(['5565999991234', '5565988884321']);
    expect(evo.sent[0].text).toContain('RB está fora do ar');
    expect((await rows()).every((r) => r.status === 'sent')).toBe(true);

    await alerts.upsertRule('device_offline', { enabled: true, cooldown_min: 0, channel_ids: [] });
    await alerts.upsertRule('device_offline', { enabled: true, cooldown_min: 0 }); // the choice stays
    await alerts.dispatch('device_offline', 'RB is offline: timeout', { deviceName: 'RB' });
    expect(await rows()).toHaveLength(2);
    await alerts.upsertRule('device_offline', { enabled: true, cooldown_min: 0, channel_ids: [(await service.channel())!.id] });
    await alerts.dispatch('device_offline', 'RB is offline: timeout', { deviceName: 'RB' });
    expect(await rows()).toHaveLength(4);
  });

  it('tells the organization’s contacts when a device goes offline, each number once, and nothing else', async () => {
    await db.query(`INSERT INTO app_settings (key, value) VALUES ('organization', $1)`, [JSON.stringify({
      offline_alerts: true, coordinator_name: 'Ana', coordinator_whatsapp: '5565999991234', support_name: 'Davi', support_whatsapp: '5565966664321',
    })]);
    try {
      await service.enqueue({ ...config }, 'device_offline', 'x', {});
      expect((await rows()).map((r) => r.number)).toEqual(['5565999991234', '5565988884321', '5565966664321']);
      await db.query(`DELETE FROM whatsapp_messages`);
      expect(await service.enqueue({ ...config, recipients: [] }, 'device_online', 'x', {})).toBe(true);
      expect(await rows()).toHaveLength(2);
      expect(await service.enqueue({ ...config, recipients: [] }, 'high_cpu', 'x', {})).toBe(false);
    } finally {
      await db.query(`DELETE FROM app_settings WHERE key = 'organization'`);
    }
  });

  describe('by site', () => {
    let site: { a: number; b: number };
    let device: number;
    const user = async (name: string, whatsapp: string | null) => (await db.query<{ id: number }>(
      `INSERT INTO users (username, password_hash, role, whatsapp) VALUES ($1, 'x', 'viewer', $2) RETURNING id`, [name, whatsapp]))[0].id;
    const sentTo = async (recipients: object[], event: string, ctx: object) => {
      await db.query(`DELETE FROM whatsapp_messages`);
      await service.enqueue({ ...config, recipients: recipients as typeof config.recipients }, event, 'x', ctx);
      return (await rows()).map((r) => r.number);
    };
    const ana = (site_ids: number[] | null) => ({ name: 'Ana', number: '5565999991234', enabled: true, site_ids });

    beforeAll(async () => {
      const [a, b] = await db.query<{ id: number }>(`INSERT INTO sites (name) VALUES ('A'), ('B') RETURNING id`);
      site = { a: a.id, b: b.id };
      device = (await db.query<{ id: number }>(
        `INSERT INTO devices (name, ip_address, api_username, api_password_encrypted, site_id) VALUES ('RB', '192.0.2.1', 'u', 'x', $1) RETURNING id`, [site.a]))[0].id;
    });

    it('sends an alert only to those who follow its site', async () => {
      expect(await sentTo([ana([site.a])], 'high_cpu', { deviceId: device })).toHaveLength(1);
      expect(await sentTo([ana([site.b])], 'high_cpu', { deviceId: device })).toHaveLength(0);
      expect(await sentTo([ana([])], 'high_cpu', { deviceId: device })).toHaveLength(0);
      expect(await sentTo([ana([site.b])], 'device_offline', { siteId: site.b })).toHaveLength(1);
      // About the whole system: only those who get every site.
      expect(await sentTo([ana([site.a, site.b])], 'platform_backup_failed', {})).toHaveLength(0);
      expect(await sentTo([ana(null)], 'platform_backup_failed', {})).toHaveLength(1);
    });

    it('reads an account when sending: its number, and the sites it may see', async () => {
      const id = await user('bia', '5565988884321');
      const bia = (site_ids: number[] | null) => ({ user_id: id, name: '', number: '', enabled: true, site_ids });
      expect(await sentTo([bia(null)], 'high_cpu', { deviceId: device })).toEqual(['5565988884321']);
      await db.query(`UPDATE users SET whatsapp = '5565911112222' WHERE id = $1`, [id]);
      expect(await sentTo([bia([site.a])], 'high_cpu', { deviceId: device })).toEqual(['5565911112222']);
      // Listed by number too: one message.
      expect(await sentTo([bia(null), { ...ana(null), number: '5565911112222' }], 'high_cpu', { deviceId: device })).toHaveLength(1);

      await db.query(`INSERT INTO user_site_roles (user_id, site_id, role) VALUES ($1, $2, 'viewer')`, [id, site.b]);
      expect(await sentTo([bia(null)], 'high_cpu', { deviceId: device })).toHaveLength(0);
      expect(await sentTo([bia([site.a])], 'high_cpu', { deviceId: device })).toHaveLength(0);
      expect(await sentTo([bia(null)], 'platform_backup_failed', {})).toHaveLength(0);
      expect(await sentTo([bia(null)], 'high_cpu', { siteId: site.b })).toHaveLength(1);

      // A group reaches its sites too.
      const [group] = await db.query<{ id: number }>(`INSERT INTO site_groups (name) VALUES ('G') RETURNING id`);
      await db.query(`UPDATE sites SET group_id = $1 WHERE id = $2`, [group.id, site.a]);
      await db.query(`INSERT INTO user_group_roles (user_id, group_id, role) VALUES ($1, $2, 'viewer')`, [id, group.id]);
      expect(await sentTo([bia(null)], 'high_cpu', { deviceId: device })).toHaveLength(1);

      await db.query(`UPDATE users SET whatsapp = NULL WHERE id = $1`, [id]);
      expect(await sentTo([bia(null)], 'high_cpu', { siteId: site.b })).toHaveLength(0);
      await db.query(`DELETE FROM users WHERE id = $1`, [id]);
      expect(await sentTo([bia(null)], 'high_cpu', { siteId: site.b })).toHaveLength(0);
    });

    it('lets the choice made here win over the organization’s contacts', async () => {
      await db.query(`INSERT INTO app_settings (key, value) VALUES ('organization', $1)`, [JSON.stringify({
        offline_alerts: true, coordinator_name: 'Ana', coordinator_whatsapp: '5565999991234',
      })]);
      try {
        expect(await sentTo([ana([site.b])], 'device_offline', { deviceId: device })).toHaveLength(0);
        expect(await sentTo([{ ...ana([site.b]), enabled: false }], 'device_offline', { deviceId: device })).toHaveLength(1);
        expect(await sentTo([], 'device_offline', { deviceId: device })).toHaveLength(1);
      } finally {
        await db.query(`DELETE FROM app_settings WHERE key = 'organization'`);
      }
    });
  });

  it('keeps messages while the phone is disconnected, without using up tries', async () => {
    evo.state = 'close';
    await service.enqueue({ ...config, recipients: [config.recipients[0]] }, 'device_offline', 'x', {});
    for (let i = 0; i < 8; i++) { await makeDue(); await service.sendDue(); }
    expect(await rows()).toEqual([expect.objectContaining({ status: 'queued', attempts: 0, waiting: true, last_error: expect.stringMatching(/não está conectada/) })]);
    evo.state = 'open';
    await makeDue();
    await service.sendDue();
    expect(evo.sent).toHaveLength(1);
    expect((await rows())[0]).toMatchObject({ status: 'sent', last_error: null });
  });

  it('gives up after five failed tries, and at once on a number without WhatsApp', async () => {
    evo.failWith = 500;
    await service.enqueue({ ...config, recipients: [config.recipients[0]] }, 'device_offline', 'x', {});
    for (let i = 0; i < 5; i++) {
      expect((await rows())[0]).toMatchObject({ status: 'queued', attempts: i });
      await makeDue();
      await service.sendDue();
    }
    expect((await rows())[0]).toMatchObject({ status: 'failed', attempts: 5 });

    evo.failWith = null;
    await service.enqueue({ ...config, recipients: [{ ...config.recipients[0], number: '5565900000000' }, config.recipients[0]] }, 'device_offline', 'x', {});
    await service.sendDue();
    expect((await rows()).slice(1)).toEqual([
      expect.objectContaining({ status: 'failed', attempts: 1, last_error: 'Esse número não tem WhatsApp.' }),
      expect.objectContaining({ status: 'sent' }),
    ]);
  });

  it('drops what could not go out in a day, and sends nothing while turned off', async () => {
    await service.enqueue({ ...config, recipients: [config.recipients[0]] }, 'device_offline', 'x', {});
    await service.save(config, false);
    await service.sendDue();
    expect((await rows())[0].status).toBe('queued');
    await db.query(`UPDATE whatsapp_messages SET created_at = NOW() - INTERVAL '25 hours'`);
    await service.save(config, true);
    await service.sendDue();
    expect((await rows())[0]).toMatchObject({ status: 'failed', last_error: 'Não foi entregue em 24 horas.' });
    expect(evo.sent).toHaveLength(0);
  });

  it('records a test, sent or not', async () => {
    await service.sendTest('5565999991234', 'Ana');
    evo.state = 'close';
    await expect(service.sendTest('5565999991234', 'Ana')).rejects.toThrow(/não está conectada/);
    expect((await rows()).map((r) => r.status)).toEqual(['sent', 'failed']);
  });
});
