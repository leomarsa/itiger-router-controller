/**
 * Point-to-point links against a real database: pairing the two ends, the
 * alerts, what an account of one site sees, and the scans that skip them.
 * Runs when PG_E2E_URL names a test database; skipped otherwise.
 */
let currentUser: Record<string, unknown> = { userId: 1, role: 'admin' };
jest.mock('../../middleware/auth', () => ({
  ...jest.requireActual('../../middleware/auth'),
  requireAuth: (req: { user?: unknown; siteId?: unknown }, _s: unknown, next: () => void) => {
    const user = JSON.parse(JSON.stringify(currentUser)) as { siteRoles?: Record<string, string> };
    if (user.siteRoles) req.siteId = Object.keys(user.siteRoles).map(Number);
    req.user = user;
    next();
  },
}));

const vitals = jest.fn();
jest.mock('../latestMetrics', () => ({ ...jest.requireActual('../latestMetrics'), deviceVitals: (id: number) => vitals(id) }));

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { Client } from 'pg';
import express from 'express';
import request from 'supertest';
import type { AlignmentPeer, AlignmentRadio, AlignmentSnapshot } from '../mikrotik/antennaAlignment';

const PG = process.env.PG_E2E_URL;
const suite = PG ? describe : describe.skip;
jest.setTimeout(120_000);

const AP = '02:00:00:00:00:0A';
const ST = '02:00:00:00:00:0B';

suite('point-to-point links', () => {
  /* eslint-disable @typescript-eslint/no-require-imports */
  let db: typeof import('../../config/database');
  let store: typeof import('../ptpStore');
  let alerts: typeof import('../ptpAlerts');
  let dispatch: jest.SpyInstance;
  let app: express.Express;
  let a: { id: number; device_type: string };
  let b: { id: number; device_type: string };
  let siteA: number;
  let siteB: number;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mtm-e2e-ptp-'));

  const at = (sec: number) => new Date(Date.now() - sec * 1000);
  const peer = (mac: string, over: Partial<AlignmentPeer> = {}): AlignmentPeer => ({
    mac_address: mac, connected: true, source: 'registration', signal_dbm: -60, remote_signal_dbm: null, chain_signals: [], snr_db: 35, tx_ccq: 90, rx_ccq: 88,
    tx_rate_mbps: 200, rx_rate_mbps: 180, signal_quality: null, sector_info: null, distance_m: null, ...over });
  const snap = (over: Partial<AlignmentRadio>): AlignmentSnapshot => ({ sampled_at: '', warnings: [], radios: [{
    key: 'wireless:wlan1', name: 'wlan1', mac_address: AP, package: 'wireless', mode: 'bridge', ssid: 'enlace', disabled: false, peers: [], error: null, ...over }] });
  const apSees = (when: Date, ...peers: AlignmentPeer[]) => store.storePtp(a, snap({ peers }), when);
  const stSees = (when: Date, ...peers: AlignmentPeer[]) => store.storePtp(b, snap({ mac_address: ST, mode: 'station-bridge', peers }), when);
  const list = async () => (await request(app).get('/ptp')).body as { links: Record<string, any>[]; problems: unknown[] }; // eslint-disable-line @typescript-eslint/no-explicit-any
  const said = () => dispatch.mock.calls.map((c) => [c[0], c[1]]);

  beforeAll(async () => {
    const url = new URL(PG!);
    if (!/e2e|test/i.test(url.pathname)) throw new Error('PG_E2E_URL must name a test database');
    const admin = new Client({ connectionString: PG });
    await admin.connect();
    await admin.query(`DROP DATABASE IF EXISTS mtm_e2e_ptp WITH (FORCE)`);
    await admin.query(`CREATE DATABASE mtm_e2e_ptp`);
    await admin.end();
    url.pathname = '/mtm_e2e_ptp';
    process.env.DATABASE_URL = url.toString();
    process.env.SECRETS_DIR = dir;
    jest.resetModules();
    require('../../utils/secrets').initSecrets();
    db = require('../../config/database');
    const { runMigrations } = require('../../db/migrate');
    await runMigrations();
    await runMigrations(); // an update runs them again
    store = require('../ptpStore');
    alerts = require('../ptpAlerts');
    dispatch = jest.spyOn(require('../AlertService').alertService, 'dispatch').mockResolvedValue(undefined);
    await require('../../routes/alerts').ensureDefaultRules();
    await db.query(`UPDATE alert_rules SET enabled = TRUE WHERE event_type = 'ptp_rate_low'`);
    siteA = (await db.query<{ id: number }>(`INSERT INTO sites (name) VALUES ('A') RETURNING id`))[0]!.id;
    siteB = (await db.query<{ id: number }>(`INSERT INTO sites (name) VALUES ('B') RETURNING id`))[0]!.id;
    app = express();
    app.use(express.json());
    app.use('/ptp', require('../../routes/ptp').default);
  });
  afterAll(async () => { await db?.pool.end(); fs.rmSync(dir, { recursive: true, force: true }); });
  beforeEach(async () => {
    dispatch.mockClear();
    currentUser = { userId: 1, role: 'admin' };
    await db.query(`DELETE FROM ptp_links`);
    await db.query(`DELETE FROM devices`);
    const device = async (name: string, ip: string, mac: string, mode: string) => {
      const [d] = await db.query<{ id: number; device_type: string }>(
        `INSERT INTO devices (name, ip_address, api_username, api_password_encrypted, status, site_id, device_type)
         VALUES ($1, $2, 'x', 'x', 'online', $3, 'wireless_ap') RETURNING id, device_type`, [name, ip, siteA]);
      await db.query(`INSERT INTO wireless_interfaces (device_id, name, mac_address, mode, disabled, config_json) VALUES ($1, 'wlan1', $2, $3, FALSE, '{}')`, [d!.id, mac, mode]);
      return d!;
    };
    a = await device('torre', '198.51.100.1', AP, 'bridge');
    b = await device('fazenda', '198.51.100.2', ST, 'station-bridge');
  });

  it('joins the two ends into one link, whichever is read first', async () => {
    await stSees(at(30), peer(AP, { signal_dbm: -61 }));
    expect((await list()).links).toEqual([expect.objectContaining({
      up: true, ap: expect.objectContaining({ device_id: a.id, name: 'torre', radio: 'wlan1', reading: null }), station: expect.objectContaining({ device_id: b.id }) })]);
    await apSees(at(0), peer(ST, { signal_dbm: -63 }));
    const { links } = await list();
    expect(links).toHaveLength(1);
    expect(links[0]).toMatchObject({ ssid: 'enlace', outages_24h: 0, ap: { reading: { signal_dbm: -63, tx_ccq: 90 } }, station: { reading: { signal_dbm: -61 } } });
    const history = (await request(app).get(`/ptp/${links[0]!.id}/history?range=1h`)).body as { side: string }[];
    expect(history.map((h) => h.side).sort()).toEqual(['ap', 'station']);
    expect((await request(app).get(`/ptp/${links[0]!.id}/history?range=9y`)).status).toBe(400);
  });

  it('reads both ends at the same moment without losing one', async () => {
    await Promise.all([apSees(at(0), peer(ST)), stSees(at(0), peer(AP))]);
    const { links } = await list();
    expect(links).toHaveLength(1);
    expect([links[0]!.ap.reading.connected, links[0]!.station.reading.connected]).toEqual([true, true]);
  });

  it('tells once when the link falls and when it is back, and keeps the outage', async () => {
    await stSees(at(600), peer(AP));
    await apSees(at(600), peer(ST));
    await apSees(at(300));
    await alerts.checkPtp();
    expect(dispatch).not.toHaveBeenCalled(); // that reading is old by now
    await apSees(at(0));
    await alerts.checkPtp();
    await alerts.checkPtp();
    expect(said()).toEqual([['ptp_link_down', 'Wireless link torre ↔ fazenda has been down for 5 min.']]);
    expect(dispatch.mock.calls[0]![2]).toMatchObject({ deviceId: b.id, deviceName: 'torre ↔ fazenda' });
    dispatch.mockClear();
    await stSees(at(0), peer(AP));
    await alerts.checkPtp();
    await alerts.checkPtp();
    expect(said()).toEqual([['ptp_link_up', 'Wireless link torre ↔ fazenda is up again.']]);
    const { links } = await list();
    expect(links[0]).toMatchObject({ up: true, outages_24h: 1 });
    expect((await request(app).get(`/ptp/${links[0]!.id}/outages`)).body).toEqual([expect.objectContaining({ ended_at: expect.any(String) })]);
  });

  it('a nickname is set, changed and removed, and goes in the alerts', async () => {
    await stSees(at(600), peer(AP));
    const id = (await list()).links[0]!.id;
    const name = (nickname: unknown) => request(app).put(`/ptp/${id}/nickname`).send({ nickname });
    expect((await name('x'.repeat(81))).status).toBe(400);
    expect((await name(5)).status).toBe(400);
    expect((await name('  Torre   Norte ')).body).toEqual({ id, nickname: 'Torre Norte' });
    await apSees(at(300));
    await apSees(at(0));
    await alerts.checkPtp();
    expect(said()).toEqual([['ptp_link_down', 'Wireless link Torre Norte (torre ↔ fazenda) has been down for 5 min.']]);
    expect((await list()).links[0]).toMatchObject({ nickname: 'Torre Norte' });
    expect((await name(' ')).body).toEqual({ id, nickname: null });
    currentUser = { userId: 2, role: 'viewer', siteRoles: { [siteA]: 'viewer' } };
    expect((await name('outro')).status).toBe(403);
  });

  it('shows the health of the radios in reach', async () => {
    vitals.mockImplementation((id: number) => Promise.resolve({ cpu: id === a.id ? 7 : 9, memory_used: 1, memory_total: 4, read_at: at(5).toISOString(), temperatures: [], voltage: 24.1 }));
    await stSees(at(0), peer(AP));
    const id = (await list()).links[0]!.id;
    const health = () => request(app).get(`/ptp/${id}/health`);
    expect((await health()).body).toEqual({ ap: expect.objectContaining({ cpu: 7, voltage: 24.1, status: 'online' }), station: expect.objectContaining({ cpu: 9 }) });
    await db.query(`UPDATE devices SET site_id = $2 WHERE id = $1`, [b.id, siteB]);
    currentUser = { userId: 2, role: 'viewer', siteRoles: { [siteA]: 'viewer' } };
    expect((await health()).body).toEqual({ ap: expect.objectContaining({ cpu: 7 }), station: null });
    vitals.mockRejectedValue(new Error('down'));
    expect((await health()).status).toBe(503);
  });

  it('says nothing about a link set not to alert, or in maintenance', async () => {
    await stSees(at(600), peer(AP));
    const id = (await list()).links[0]!.id;
    expect((await request(app).put(`/ptp/${id}/watch`).send({ watched: 'no' })).status).toBe(400);
    expect((await request(app).put(`/ptp/${id}/watch`).send({ watched: false })).status).toBe(200);
    await stSees(at(200));
    await stSees(at(0));
    await alerts.checkPtp();
    await request(app).put(`/ptp/${id}/watch`).send({ watched: true });
    // The far end's window silences the link too.
    await db.query(`INSERT INTO maintenance_windows (name, device_ids, start_at, end_at) VALUES ('w', $1, NOW() - INTERVAL '1 hour', NOW() + INTERVAL '1 hour')`, [[a.id]]);
    await alerts.checkPtp();
    await db.query(`DELETE FROM maintenance_windows`);
    expect(dispatch).not.toHaveBeenCalled();
  });

  it('compares signal and rate with the usual of the link, and tells once', async () => {
    await stSees(at(0), peer(AP));
    const id = (await list()).links[0]!.id;
    await db.query(
      `INSERT INTO ptp_samples (link_id, side, at, signal_dbm, tx_rate_mbps)
       SELECT $1, 'station', date_trunc('minute', NOW()) - make_interval(mins => m), -80, 200 FROM generate_series(61, 500) m`, [id]);
    const recent = (signal: number, rate: number) => db.query(
      `INSERT INTO ptp_samples (link_id, side, at, signal_dbm, tx_rate_mbps)
       SELECT $1, 'station', date_trunc('minute', NOW()) - make_interval(mins => m), $2, $3 FROM generate_series(0, 14) m
       ON CONFLICT (link_id, side, at) DO UPDATE SET signal_dbm = EXCLUDED.signal_dbm, tx_rate_mbps = EXCLUDED.tx_rate_mbps`, [id, signal, rate]);
    await store.refreshUsual();
    await recent(-82, 190); // weak, and normal for it
    await alerts.checkPtp();
    expect(dispatch).not.toHaveBeenCalled();
    await recent(-90, 60);
    await alerts.checkPtp();
    await alerts.checkPtp();
    expect(said()).toEqual([
      ['ptp_signal_low', 'Wireless link torre ↔ fazenda: signal at fazenda is -90 dBm, 10 dB below its usual -80 dBm.'],
      ['ptp_rate_low', 'Wireless link torre ↔ fazenda: fazenda is transmitting at 60 Mbps, 70% below its usual 200 Mbps.'],
    ]);
    dispatch.mockClear();
    await recent(-80, 200);
    await alerts.checkPtp();
    await recent(-90, 200);
    await alerts.checkPtp();
    expect(said().map((c) => c[0])).toEqual(['ptp_signal_low']);
  });

  it("across two sites: each account sees its own end only, and the alert goes to who receives every site", async () => {
    await db.query(`UPDATE devices SET site_id = $1 WHERE id = $2`, [siteB, b.id]);
    await stSees(at(600), peer(AP));
    await apSees(at(300));
    await apSees(at(0));
    await alerts.checkPtp();
    expect(dispatch.mock.calls[0]![2]).toMatchObject({ siteId: null });
    expect(dispatch.mock.calls[0]![2].deviceId).toBeUndefined();

    const id = (await list()).links[0]!.id;
    await request(app).put(`/ptp/${id}/nickname`).send({ nickname: 'Torre até a fazenda' });
    currentUser = { userId: 2, role: 'operator', siteRoles: { [siteA]: 'operator' } };
    const res = await request(app).get('/ptp');
    expect(res.body.links).toEqual([expect.objectContaining({
      ap: expect.objectContaining({ name: 'torre', other_site: false }), station: expect.objectContaining({ name: null, reading: null, other_site: true }) })]);
    expect(res.text).not.toContain('fazenda');
    expect((await request(app).get(`/ptp/${id}/history`)).body.every((p: { side: string }) => p.side === 'ap')).toBe(true);
    expect((await request(app).put(`/ptp/${id}/watch`).send({ watched: false })).status).toBe(404);
    expect((await request(app).put(`/ptp/${id}/nickname`).send({ nickname: 'x' })).status).toBe(404);
    expect((await request(app).delete(`/ptp/${id}`)).status).toBe(404);
    const [other] = await db.query<{ id: number }>(`INSERT INTO sites (name) VALUES ('C') RETURNING id`);
    currentUser = { userId: 3, role: 'viewer', siteRoles: { [other!.id]: 'viewer' } };
    expect((await list()).links).toEqual([]);
    expect((await request(app).get(`/ptp/${id}/outages`)).status).toBe(404);
  });

  it('a viewer reads and changes nothing; an operator can forget a link', async () => {
    await stSees(at(0), peer(AP));
    const id = (await list()).links[0]!.id;
    currentUser = { userId: 2, role: 'viewer', siteRoles: { [siteA]: 'viewer' } };
    expect((await request(app).delete(`/ptp/${id}`)).status).toBe(403);
    currentUser = { userId: 2, role: 'operator', siteRoles: { [siteA]: 'operator' } };
    expect((await request(app).delete(`/ptp/${id}`)).status).toBe(204);
    expect((await list()).links).toEqual([]);
  });

  it('follows a station to another access point', async () => {
    await stSees(at(60), peer(AP));
    await apSees(at(60), peer(ST));
    await stSees(at(0), peer('02:00:00:00:00:0D'));
    await apSees(at(0), peer(ST)); // still on the old one's list
    expect((await list()).links).toEqual([expect.objectContaining({
      up: true, ap: expect.objectContaining({ mac: '02:00:00:00:00:0D', device_id: null, name: null, reading: null }) })]);
  });

  it('shows a radio that could not be read', async () => {
    await store.storePtp(a, snap({ error: 'Radio monitor could not be read.' }));
    expect((await list()).problems).toEqual([{ device_id: a.id, device_name: 'torre', problem: 'wlan1' }]);
    await apSees(at(0), peer(ST));
    expect((await list()).problems).toEqual([]);
  });

  it('reads the radios of links once a minute, and leaves other devices alone', async () => {
    const t = Date.now();
    expect(await store.ptpReadDue(b.id, 'wireless_ap', t)).toBe(true);
    expect(await store.ptpReadDue(b.id, 'wireless_ap', t + 30_000)).toBe(false);
    expect(await store.ptpReadDue(b.id, 'wireless_ap', t + 60_000)).toBe(true);
    expect(await store.ptpReadDue(a.id, 'wireless_ap', t)).toBe(false);
    await stSees(at(0), peer(AP));
    expect(await store.ptpReadDue(a.id, 'wireless_ap', t + 60_000)).toBe(true);
  });

  it("scheduled scans skip a link's radio, with its other networks, and link devices", async () => {
    await db.query(`INSERT INTO wireless_interfaces (device_id, name, mode, disabled, config_json) VALUES
      ($1, 'wlan2', 'ap-bridge', FALSE, '{}'), ($1, 'wlan3', 'ap-bridge', FALSE, '{"master-interface":"wlan1"}')`, [a.id]);
    expect((await store.scannableRadios(a.id)).map((r) => r.name)).toEqual(['wlan1', 'wlan2', 'wlan3']);
    expect(await store.scannableRadios(b.id)).toEqual([]);
    await stSees(at(0), peer(AP));
    expect((await store.scannableRadios(a.id)).map((r) => r.name)).toEqual(['wlan2']);
    await db.query(`UPDATE devices SET device_type = 'wisp' WHERE id = $1`, [a.id]);
    expect(await store.scannableRadios(a.id)).toEqual([]);
  });
});
