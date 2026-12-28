const sent: { number: string; text: string }[] = [];
let whatsappFails: Error | null = null;
jest.mock('../../services/whatsapp/evolutionClient', () => ({
  ...jest.requireActual('../../services/whatsapp/evolutionClient'),
  requireOpen: async () => {},
  sendText: async (_server: unknown, number: string, text: string) => { if (whatsappFails) throw whatsappFails; sent.push({ number, text }); },
}));

/**
 * Buying a plan by Pix against a real database, a pretend router and a pretend
 * Mercado Pago: nobody gets in without paying, and whoever paid always does.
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
    else if (verb === 'login') rows.push({ '.id': `*${++this.n}`, user: params['user']!, address: params['ip']!, 'mac-address': params['mac-address']! });
    else if (verb === 'remove') rows.splice(i, 1);
    else return rows.map((r) => ({ ...r }));
    return [];
  }
}

const HS = '/ip/hotspot';
const GUEST = { name: 'Marina Alves Costa', cpf: '529.982.247-25', phone: '(65) 99999-1234', adult: true, accept: true, email: 'Marina@Exemplo.com' };
const LINK = 'http://10.5.50.1/login';
const MAC = 'AA:BB:CC:00:11:22';

suite('selling by Pix', () => {
  /* eslint-disable @typescript-eslint/no-require-imports */
  let db: typeof import('../../config/database');
  let purchases: typeof import('../../services/guestPortal/purchases');
  let access: typeof import('../../services/guestPortal/access');
  let app: express.Express;
  let guests: express.Express;
  let router: FakeRouter;
  let deviceId: number;
  let gateway: number;
  let plan: number;
  const realFetch = global.fetch;
  const orders = new Map<string, Record<string, unknown>>();
  const payments: Record<string, unknown>[] = [];
  let mpUp = true;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mtm-e2e-sale-'));
  const api = (method: 'get' | 'post' | 'put' | 'delete', url: string, body?: object) => request(app)[method](`/p${url}`).query({ deviceId }).send(body);
  const config = async (over: object = {}) => ({
    ...(await api('get', '/')).body.config, controller: 'Pousada Exemplo Ltda', document: '11.222.333/0001-81', contact: 'privacidade@exemplo.com', pix: true, gateway_id: gateway, seller_address: 'Rua das Flores, 100, Cuiabá, MT', ...over,
  });
  const open = async (over: object = {}) => {
    const r = await api('put', '/', { config: await config(over), enabled: true, reviewed: true });
    expect(r.body).toEqual({ ok: true, enabled: true });
    expect((await api('post', '/router', { server: 'guest' })).body).toEqual({ ok: true });
    return new URL((await api('get', '/')).body.url).pathname;
  };
  const buy = (page: string, body: object = {}, cookie = '') => request(guests).post(`${page}/comprar`).set('Cookie', cookie).send({ plan, mac: MAC, link: LINK, ...body });
  const state = async (sale: string) => { await db.query(`UPDATE guest_purchases SET checked_at = NULL`); return (await request(guests).get(`${sale}/estado`)).body.state; };
  const go = (sale: string, what: 'navegar' | 'entrar') => request(guests).post(`${sale}/${what}`).send({});
  const cookieOf = (r: request.Response) => String(r.headers['set-cookie']).split(';')[0]!;

  beforeAll(async () => {
    const url = new URL(PG!);
    if (!/e2e|test/i.test(url.pathname)) throw new Error('PG_E2E_URL must name a test database');
    const admin = new Client({ connectionString: PG });
    await admin.connect();
    await admin.query(`DROP DATABASE IF EXISTS mtm_e2e_sale WITH (FORCE)`);
    await admin.query(`CREATE DATABASE mtm_e2e_sale`);
    await admin.end();
    url.pathname = '/mtm_e2e_sale';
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
    purchases = require('../../services/guestPortal/purchases');
    app = express();
    app.use(express.json({ limit: '1mb' }));
    app.use('/p', require('../guestPortal').default);
    app.use(require('../../middleware/errorHandler').errorHandler);
    guests = require('../../services/guestPortal/app').guestApp();
    for (const level of ['error', 'warn'] as const) jest.spyOn(console, level).mockImplementation(() => {});
    global.fetch = (async (url: string, init: { method?: string; body?: string }) => {
      if (!mpUp) throw new Error('down');
      if (init.method === 'POST') {
        const sent = JSON.parse(init.body!);
        const id = `ORD${orders.size + 1}`;
        orders.set(id, { ...sent, id, status: 'action_required', status_detail: 'waiting_transfer' });
        sent.transactions.payments[0].payment_method.qr_code = `00020126580014br.gov.bcb.pix-${id}`;
        return new Response(JSON.stringify(orders.get(id)), { status: 201 });
      }
      const { pathname, searchParams } = new URL(url);
      if (pathname === '/v1/payments/search') return new Response(JSON.stringify({ results: payments.filter((p) => p.external_reference === searchParams.get('external_reference')) }));
      if (pathname.startsWith('/v1/payments/')) {
        const found = payments.find((p) => String(p.id) === pathname.split('/').at(-1));
        return new Response(JSON.stringify(found ?? {}), { status: found ? 200 : 404 });
      }
      return new Response(JSON.stringify(orders.get(url.split('/').at(-1)!) ?? {}), { status: 200 });
    }) as unknown as typeof fetch;
  });
  afterAll(async () => { global.fetch = realFetch; await db?.pool.end(); fs.rmSync(dir, { recursive: true, force: true }); });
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
    orders.clear();
    payments.length = 0;
    sent.length = 0;
    whatsappFails = null;
    await db.query(`DELETE FROM alert_channels WHERE type = 'evolution'`);
    mpUp = true;
    await db.query(`DELETE FROM guest_purchases`);
    await db.query(`DELETE FROM payment_gateways`);
    await db.query(`DELETE FROM hotspot_plans`);
    gateway = (await db.queryOne<{ id: number }>(`INSERT INTO payment_gateways (name, provider, test, credentials_encrypted) VALUES ('Conta', 'mercadopago', TRUE, $1) RETURNING id`,
      [require('../../utils/crypto').encrypt(JSON.stringify({ key: 'APP_USR-1' }))]))!.id;
    plan = (await db.queryOne<{ id: number }>(`INSERT INTO hotspot_plans (name, price_cents, minutes, down_mbps, up_mbps, max_devices) VALUES ('Um dia', 890, 1440, 20, 10, 2) RETURNING id`))!.id;
  });

  it('sells a plan: charge, minutes to pay, payment, and the code on the router', async () => {
    const page = await open();
    const front = (await request(guests).get(page)).text;
    expect(front).toContain(`data-plan="${plan}"`);
    expect(front).toMatch(/data-resumo="Um dia" data-preco="R\$.8,90"/);
    expect(front).toMatch(/id="passo2"[\s\S]*<\/header>[\s\S]*id="resumo"/);
    const r = await buy(page, GUEST);
    expect(r.status).toBe(201);
    const [order] = [...orders.values()];
    expect(order).toMatchObject({ total_amount: '8.90', external_reference: r.body.page.split('/').at(-1), payer: { email: 'marina@exemplo.com', first_name: 'Marina' } });
    expect(JSON.stringify(order)).not.toMatch(/52998224725|99999/);

    const sale = r.body.page as string;
    const waiting = (await request(guests).get(sale)).text;
    for (const part of ['00020126580014br.gov.bcb.pix-ORD1', '<svg', 'Pousada Exemplo Ltda', 'Rua das Flores', '7 dias', 'Venda de teste']) expect(waiting).toContain(part);
    expect(waiting).not.toMatch(/Marina|529\.?982/);
    expect((await go(sale, 'entrar')).status).toBe(409);
    expect(router.rows(`${HS}/user`)).toEqual([]);

    // Online for a few minutes, and back to the sale.
    const pay = new URL((await go(sale, 'navegar')).body.go);
    const short = router.rows(`${HS}/user`)[0]!;
    expect(short).toMatchObject({ 'limit-uptime': '180s', profile: 'guest-guest' });
    expect(pay.searchParams.get('username')).toBe(short['name']);
    expect(pay.searchParams.get('dst')).toBe(`https://wifi.exemplo.com.br${sale}?livre=1`);
    // Back from the router, the page says so; opened by itself, it still offers the internet.
    const back = (await request(guests).get(`${sale}?livre=1`)).text;
    expect(back).toContain('Internet liberada');
    expect(back).toMatch(/id="pedir" hidden/);
    expect((await request(guests).get(sale)).text).not.toContain('Internet liberada');
    await db.query(`UPDATE guest_accesses SET created_at = created_at - INTERVAL '4 minutes' WHERE kind = 'pay'`);
    expect((await request(guests).get(`${sale}?livre=1`)).text).not.toContain('Internet liberada');
    expect(await state(sale)).toBe('pending');

    Object.assign(order!, { status: 'processed', status_detail: 'accredited' });
    expect(await state(sale)).toBe('ready');
    const bought = router.rows(`${HS}/user`)[1]!;
    expect(bought).toMatchObject({ 'limit-uptime': '86400s', profile: 'guest-20M-10M-2', password: '' });
    expect(router.rows(`${HS}/user/profile`).find((p) => p['name'] === 'guest-20M-10M-2')).toMatchObject({ 'rate-limit': '10M/20M', 'shared-users': '2' });
    expect((await request(guests).get(sale)).text).toContain(bought['name']);
    router.rows(`${HS}/active`).push({ '.id': '*A', user: short['name']! });
    expect((await go(sale, 'entrar')).body.go).toBe(`${LINK}?username=${bought['name']}&password=`);
    // The minutes to pay are over: the router would answer "already in" otherwise.
    expect(router.rows(`${HS}/active`)).toEqual([]);
    expect(short['disabled']).toBe('yes');

    // Found again by the same phone, and typed by hand on another.
    const again = (await request(guests).get(page).set('Cookie', cookieOf(r))).text;
    expect(again).toContain('Continuar com o plano');
    expect((await request(guests).post(`${page}/entrar`).set('Cookie', cookieOf(r)).send({ kind: 'voucher', code: bought['name'], link: LINK })).status).toBe(200);
  });

  it('delivers later when the page was closed, or the router did not answer', async () => {
    const sale = (await buy(await open(), GUEST)).body.page as string;
    const execute = router.execute.bind(router);
    router.execute = async (cmd, params) => { if (cmd === `${HS}/user/add`) throw new Error('no such command'); return execute(cmd, params); };
    Object.assign(orders.get('ORD1')!, { status: 'processed', status_detail: 'accredited' });
    await purchases.checkPurchases();
    expect(await state(sale)).toBe('releasing');
    const { code } = (await db.queryOne<{ code: string }>(`SELECT code FROM guest_purchases`))!;
    router.execute = execute;
    await db.query(`UPDATE guest_purchases SET checked_at = NULL`);
    await Promise.all([purchases.checkPurchases(), purchases.checkPurchases(), request(guests).get(`${sale}/estado`)]);
    expect(await state(sale)).toBe('ready');
    expect(router.rows(`${HS}/user`).map((u) => u['name'])).toEqual([code]);
  });

  const connectWhatsApp = () => require('../../services/whatsapp/WhatsAppService').whatsAppService
    .save({ server_url: 'https://evo.exemplo.com.br', instance: 'x', api_key: 'k', recipients: [], templates: {} }, true);
  const paid = async (over: object = {}) => {
    const sale = (await buy(await open(over), GUEST)).body.page as string;
    Object.assign(orders.get('ORD1')!, { status: 'processed', status_detail: 'accredited' });
    expect(await state(sale)).toBe('ready');
    return sale;
  };
  const { sendVouchers } = { sendVouchers: (ms = 0) => require('../../services/guestPortal/voucherMessage').sendVouchers(ms) as Promise<void> };
  const messageState = async () => (await db.queryOne<{ whatsapp: string; whatsapp_tries: number }>(`SELECT whatsapp, whatsapp_tries FROM guest_purchases`))!;

  it('shows the support WhatsApp to the guest, and the plan in three lines', async () => {
    await connectWhatsApp();
    expect((await api('put', '/', { config: await config({ support_whatsapp: '9999-1234' }), enabled: true, reviewed: true })).body.error).toMatch(/WhatsApp de atendimento inválido/);
    await db.query(`UPDATE hotspot_plans SET name = '1 dia'`);
    const sale = await paid({ support_whatsapp: '+55 (65) 3333-1234' });
    await sendVouchers();
    expect(sent[0]!.text).toMatch(/\n\nPlano: 1 dia · 20\/10 Mbps · 2 aparelhos\nO tempo corre desde o primeiro acesso\.\n\nAtendimento: \(65\) 3333-1234$/);
    expect(sent[0]!.text).not.toContain('privacidade@exemplo.com');
    // A seller online must show an electronic address too.
    expect((await request(guests).get(sale)).text).toMatch(/wa\.me\/556533331234">\(65\) 3333-1234<\/a> ou privacidade@exemplo\.com/);
    const home = (await request(guests).get(sale.split('/compra')[0]!)).text;
    expect(home).toContain('Precisa de ajuda?');
    expect(home).toContain('<b>1&nbsp;dia</b><span class="small soft">1&nbsp;dia · 20/10&nbsp;Mbps · 2&nbsp;aparelhos</span><span class="small soft">Conta desde a ativação</span>');
  });

  it('sells time that counts only online, where the terms explain it', async () => {
    await connectWhatsApp();
    await db.query(`UPDATE hotspot_plans SET name = 'Uma hora', minutes = 60, use_within_minutes = 1440`);
    const page = await open();
    const rule = 'O tempo só passa enquanto você está conectado. Se desconectar, ele para. Use tudo em até 24 horas depois do primeiro acesso. O tempo de todos os aparelhos é somado.';
    expect((await request(guests).get(page)).text).toContain('Conta por uso, em até 24 horas depois da ativação');
    expect((await request(guests).get(`${page}/termos`)).text).toMatch(/COMO O SEU TEMPO É CONTADO[\s\S]*Por uso[\s\S]*Desde a ativação/);

    // Terms accepted before the rule existed: the plan waits for the new ones.
    const text = (await db.queryOne<{ id: number; terms: string }>(`SELECT id, terms FROM guest_portal_texts ORDER BY id DESC LIMIT 1`))!;
    await db.query(`UPDATE guest_portal_texts SET terms = 'Termos de antes' WHERE id = $1`, [text.id]);
    expect((await api('get', '/')).body.old_texts).toBe(true);
    expect((await request(guests).get(page)).text).not.toContain('data-plan');
    expect((await buy(page, GUEST)).status).toBe(409);
    const { pagesWithoutTimeTerms } = require('../../services/guestPortal/store');
    expect(await pagesWithoutTimeTerms()).toEqual([{ id: deviceId, name: expect.any(String) }]);
    expect((await api('put', '/', { config: await config(), enabled: true })).body.error).toMatch(/foram revisados/);

    const sale = await paid();
    expect((await api('get', '/')).body.old_texts).toBe(false);
    expect(await pagesWithoutTimeTerms()).toEqual([]);
    expect((await request(guests).get(sale)).text).toContain(rule);
    await sendVouchers();
    expect(sent[0]!.text).toContain('Plano: 1 hora · 20/10 Mbps · 2 aparelhos\nUse em até 24 horas após o primeiro acesso.');
    const bought = router.rows(`${HS}/user`).at(-1)!;
    expect(bought['limit-uptime']).toBe('3600s');
    expect((await db.query(`SELECT mode, valid_seconds, online_seconds FROM hotspot_vouchers WHERE name = $1`, [bought['name']])))
      .toEqual([{ mode: 'first_login', valid_seconds: 86_400, online_seconds: 3600 }]);

    // Twenty minutes in two visits, hours apart: forty are left, until the day ends.
    await go(sale, 'entrar');
    const usage = async () => (await request(app).post('/p/usage').send({})).body.rows[0];
    await access.watchConnections();
    expect(await usage()).toMatchObject({ plan: 'Uma hora', state: 'unused', total_seconds: 3600, left_seconds: 3600 });
    bought['uptime'] = '15m';
    router.tables[`${HS}/active`] = [{ '.id': '*A', user: bought['name']!, address: '10.5.50.9', 'mac-address': MAC, uptime: '5m', 'bytes-in': '1', 'bytes-out': '2' }];
    await db.query(`UPDATE hotspot_vouchers SET first_used_at = NOW() - INTERVAL '4 hours', expires_at = NOW() + INTERVAL '20 hours'`);
    await access.watchConnections();
    expect(await usage()).toMatchObject({ kind: 'pix', state: 'online', total_seconds: 3600, left_seconds: 2400, ends_at: expect.any(String) });
    router.tables[`${HS}/active`] = [];
    bought['uptime'] = '20m';
    await access.watchConnections();
    expect(await usage()).toMatchObject({ state: 'active', left_seconds: 2400 });
    const { openPurchaseOf } = purchases;
    const { registration_id: who } = await usage();
    expect(await openPurchaseOf(who)).toMatchObject({ code: bought['name'] });
    // All of it used before the deadline.
    router.tables[`${HS}/active`] = [{ '.id': '*B', user: bought['name']!, address: '10.5.50.9', 'mac-address': MAC, uptime: '40m', 'bytes-in': '1', 'bytes-out': '2' }];
    await access.watchConnections();
    router.tables[`${HS}/active`] = [];
    bought['uptime'] = '1h';
    await access.watchConnections();
    expect(await usage()).toMatchObject({ state: 'ended', left_seconds: 0 });
    expect(await openPurchaseOf(who)).toBeNull();
  });

  it('sends the code by WhatsApp once, and only where the texts say so', async () => {
    await connectWhatsApp();
    const sale = await paid();
    await sendVouchers();
    await sendVouchers();
    const code = router.rows(`${HS}/user`).at(-1)!['name']!;
    expect(sent).toEqual([{ number: '5565999991234', text: expect.stringContaining(`*${code}*`) }]);
    expect(sent[0]!.text).toBe(['(Venda de teste, sem dinheiro de verdade)', '', '✅ *Pagamento confirmado*', 'iTiger · Acesso à Internet', '', `Seu código: *${code}*`, '',
      'Plano: 1 dia · 20/10 Mbps · 2 aparelhos', 'O tempo corre desde o primeiro acesso.', '', 'Atendimento: privacidade@exemplo.com'].join('\n'));
    expect((await request(guests).get(sale)).text).toContain('Também enviamos o código');
    expect((await db.query(`SELECT 1 FROM whatsapp_messages`)).length).toBe(0);
    expect((await request(guests).get(`${sale.split('/compra')[0]}/privacidade`)).text).toContain('por WhatsApp ao celular');
    // A page saved before this existed says nothing about it, so nothing is sent.
    await db.query(`UPDATE guest_portals SET config = config - 'pix_whatsapp'`);
    expect((await api('get', '/')).body.config.pix_whatsapp).toBe(false);
  });

  it('gives the internet whatever happens to the message, and tries it again', async () => {
    const { EvolutionError } = jest.requireActual('../../services/whatsapp/evolutionClient');
    await paid();
    await sendVouchers();
    expect((await messageState()).whatsapp).toBe('waiting');
    await connectWhatsApp();
    const again = async (error: Error | null) => {
      whatsappFails = error;
      await db.query(`UPDATE guest_purchases SET whatsapp_at = NOW()`);
      await sendVouchers();
      return messageState();
    };
    expect(await again(new EvolutionError('x', 'setup'))).toEqual({ whatsapp: 'waiting', whatsapp_tries: 0 });
    expect(await again(new EvolutionError('x', 'temporary'))).toEqual({ whatsapp: 'waiting', whatsapp_tries: 1 });
    expect(await again(null)).toEqual({ whatsapp: 'sent', whatsapp_tries: 1 });
    await db.query(`UPDATE guest_purchases SET whatsapp = 'waiting', whatsapp_tries = 4`);
    expect((await again(new EvolutionError('x', 'temporary'))).whatsapp).toBe('failed');
    await db.query(`UPDATE guest_purchases SET whatsapp = 'waiting', registration_id = NULL`);
    expect((await again(null)).whatsapp).toBe('failed');
    expect(sent.length).toBe(1);
  });

  it('says the time to pay is short, and gives it once more to who paid at its end', async () => {
    const page = await open();
    const sale = (await buy(page, GUEST)).body.page as string;
    const text = (await request(guests).get(sale)).text;
    expect(text).toMatch(/Acesso temporário de 3 minutos[\s\S]*bloqueada de novo\. O voucher só é enviado por WhatsApp após a confirmação do pagamento[\s\S]*id="navegar"/);
    router.rows(`${HS}/host`).push({ '.id': '*H', 'mac-address': MAC, address: '10.5.50.7' });
    await go(sale, 'navegar');
    const pays = async () => (await db.query(`SELECT 1 FROM guest_accesses WHERE kind = 'pay'`)).length;
    await db.query(`UPDATE guest_accesses SET created_at = created_at - INTERVAL '150 seconds'`);
    await db.query(`UPDATE guest_purchases SET created_at = created_at - INTERVAL '5 minutes'`);
    router.tables[`${HS}/active`] = [];
    Object.assign(orders.get('ORD1')!, { status: 'processed', status_detail: 'accredited' });
    expect(await state(sale)).toBe('ready');
    await new Promise((r) => { setTimeout(r, 300); });
    expect(await pays()).toBe(2);
    expect(router.rows(`${HS}/active`)).toEqual([expect.objectContaining({ user: expect.stringMatching(/^p-/), 'mac-address': MAC })]);
    // What was bought has not started.
    expect(await db.query(`SELECT 1 FROM guest_accesses WHERE kind = 'pix'`)).toEqual([]);
  });

  it('does not give it again while there is time left, or to who never asked', async () => {
    for (const asked of [true, false]) {
      await db.query(`DELETE FROM guest_registrations`);
      orders.clear();
      const sale = (await buy(await open(), GUEST)).body.page as string;
      if (asked) await go(sale, 'navegar');
      Object.assign(orders.get('ORD1')!, { status: 'processed', status_detail: 'accredited' });
      expect(await state(sale)).toBe('ready');
      await new Promise((r) => { setTimeout(r, 300); });
      expect(await db.query(`SELECT 1 FROM guest_accesses WHERE kind = 'pay'`)).toHaveLength(asked ? 1 : 0);
    }
  });

  describe('the Pix to pay, by WhatsApp', () => {
    const settled = async () => { await new Promise((r) => { setTimeout(r, 300); }); await sendVouchers(); };
    const tap = async (page: string, over: object = {}) => { expect((await go((await buy(page, { ...GUEST, ...over })).body.page, 'navegar')).status).toBe(200); };
    const here = () => router.rows(`${HS}/host`).push({ '.id': '*H', 'mac-address': MAC, address: '10.5.50.7' });
    const kept = async () => (await db.query<{ charge_message: string | null }>(`SELECT charge_message FROM guest_purchases ORDER BY id`)).map((r) => r.charge_message);

    it('goes once: what to pay, and the code alone', async () => {
      await connectWhatsApp();
      here();
      const page = await open({ support_whatsapp: '65 99999-0000' });
      expect((await request(guests).get(`${page}/privacidade`)).text).toContain('enviamos os dados do Pix por WhatsApp');
      const r = await buy(page, GUEST);
      await settled();
      expect(sent).toEqual([]); // only when the button is tapped
      expect((await request(guests).get(r.body.page)).text).toContain('Ao tocar, o Pix também vai para o seu WhatsApp');
      await go(r.body.page, 'navegar');
      await settled();
      expect(sent).toEqual([
        { number: '5565999991234', text: ['(Venda de teste, sem dinheiro de verdade)', '', '💠 *Pagamento por Pix*', 'iTiger · Acesso à Internet', '',
          'Plano: 1 dia · 20/10 Mbps · 2 aparelhos', 'Valor: *R$\u00a08,90*', 'Válido por 30 minutos', '',
          'Copie o código da próxima mensagem e cole no app do seu banco, em Pix copia e cola.', '',
          'O acesso temporário é de 3 minutos, só para você pagar. Depois disso, a internet é bloqueada de novo. O voucher só é enviado por WhatsApp após a confirmação do pagamento.', '',
          'Atendimento: (65) 99999-0000'].join('\n') },
        { number: '5565999991234', text: '00020126580014br.gov.bcb.pix-ORD1' },
      ]);
      expect((await request(guests).get(r.body.page)).text).toContain('Também enviamos o Pix');
      await go(r.body.page, 'navegar');
      await settled();
      expect(sent).toHaveLength(2);
    });

    it('is not for a phone the router does not see, nor where the texts do not mention it', async () => {
      await connectWhatsApp();
      const page = await open();
      await tap(page);
      await tap(page, { mac: undefined });
      here();
      await db.query(`UPDATE guest_portals SET config = config - 'pix_charge_whatsapp'`);
      expect((await api('get', '/')).body.config.pix_charge_whatsapp).toBe(false);
      await tap(page);
      await settled();
      expect(sent).toEqual([]);
      expect(await kept()).toEqual(['unseen', 'unseen', 'off']);
      // Turned on later: the next tap sends it.
      await db.query(`UPDATE guest_portals SET config = config || '{"pix_charge_whatsapp": true}'`);
      const last = (await db.query<{ public_id: string }>(`SELECT public_id FROM guest_purchases ORDER BY id DESC LIMIT 1`))[0]!.public_id;
      await go(`${page}/compra/${last}`, 'navegar');
      await settled();
      expect(sent).toHaveLength(2);
    });

    it('stops at a few for the same number', async () => {
      const { countHit } = require('../../middleware/rateLimitRedis');
      await connectWhatsApp();
      here();
      const page = await open();
      countHit.mockImplementation(async (key: string) => ({ count: key.startsWith('rl:guest-charge:') ? 6 : 1, ttlMs: 1 }));
      await tap(page);
      await settled();
      countHit.mockImplementation(async () => ({ count: 1, ttlMs: 1 }));
      expect(sent).toEqual([]);
      expect(await kept()).toEqual(['limit']);
    });

    it('waits for WhatsApp, but not past the time to pay or the payment', async () => {
      const { EvolutionError } = jest.requireActual('../../services/whatsapp/evolutionClient');
      await connectWhatsApp();
      here();
      whatsappFails = new EvolutionError('x', 'setup');
      await tap(await open());
      await settled();
      expect(await kept()).toEqual(['waiting']);
      whatsappFails = null;
      const again = async (set: string) => { await db.query(`UPDATE guest_purchases SET charge_message_at = NOW(), ${set}`); await sendVouchers(); return sent.length; };
      expect(await again(`expires_at = NOW() + INTERVAL '4 minutes'`)).toBe(0);
      expect(await again(`expires_at = NOW() + INTERVAL '20 minutes', status = 'paid'`)).toBe(0);
      expect(await again(`status = 'pending'`)).toBe(2);
      expect(sent[0]!.text).toContain('Válido por 20 minutos');
      whatsappFails = new EvolutionError('x', 'temporary');
      await again(`charge_message = 'waiting'`);
      expect(await kept()).toEqual(['failed']);
    });
  });

  describe('the warning before the end', () => {
    const endsIn = (minutes: number) => db.query(`UPDATE hotspot_vouchers SET first_used_at = NOW() - INTERVAL '1 hour', expires_at = NOW() + make_interval(secs => $1)`, [minutes * 60]);
    const warned = async () => { await db.query(`UPDATE guest_purchases SET warning_at = NOW()`); await sendVouchers(); return sent.filter((s) => s.text.includes('terminando')).map((s) => s.text); };
    const kept = async () => (await db.queryOne<{ warning: string | null }>(`SELECT warning FROM guest_purchases`))!.warning;

    it('goes once, about 15 minutes before a plan ends on the clock', async () => {
      await connectWhatsApp();
      const sale = await paid({ support_whatsapp: '65 99999-0000', brand: 'Wi-Fi da *Praça*' });
      expect((await request(guests).get(`${sale.split('/compra')[0]}/privacidade`)).text).toContain('um único aviso por WhatsApp');
      expect(await warned()).toEqual([]); // not used yet
      await endsIn(17);
      expect(await warned()).toEqual([]);
      await endsIn(15);
      expect(await warned()).toEqual([['(Venda de teste, sem dinheiro de verdade)', '', '⏳ *Seu acesso está terminando*', 'Wi-Fi da Praça', '',
        'Restam cerca de 15 minutos do seu plano de 1 dia.', '', 'Para continuar conectado, escolha um novo plano na página de acesso do Wi-Fi.', '',
        'Atendimento: (65) 99999-0000'].join('\n')]);
      await endsIn(14);
      expect(await warned()).toHaveLength(1);
      expect(sent.at(-1)!.number).toBe('5565999991234');
    });

    it('waits for WhatsApp, says how much is left by then, and never comes late', async () => {
      const { EvolutionError } = jest.requireActual('../../services/whatsapp/evolutionClient');
      await paid({ pix_whatsapp: false });
      await endsIn(15);
      expect(await warned()).toEqual([]);
      await connectWhatsApp();
      whatsappFails = new EvolutionError('x', 'setup');
      expect(await warned()).toEqual([]);
      expect(await kept()).toBe('waiting');
      whatsappFails = null;
      await endsIn(2);
      expect(await warned()).toEqual([]);
      await db.query(`UPDATE hotspot_vouchers SET expires_at = NOW() - INTERVAL '1 minute'`);
      expect(await warned()).toEqual([]);
      await endsIn(8);
      expect(await warned()).toEqual([expect.stringContaining('Restam cerca de 8 minutos do seu plano')]);
      // It may have gone out: not tried again.
      await db.query(`UPDATE guest_purchases SET warning = 'waiting'`);
      whatsappFails = new EvolutionError('x', 'temporary');
      await warned();
      expect(await kept()).toBe('failed');
    });

    it('counts the time online of a plan by use, and its deadline', async () => {
      await connectWhatsApp();
      await db.query(`UPDATE hotspot_plans SET minutes = 120, use_within_minutes = 1440`);
      const sale = await paid();
      await go(sale, 'entrar');
      const bought = router.rows(`${HS}/user`).at(-1)!;
      const online = (uptime: string, macs = [MAC]) => {
        router.tables[`${HS}/active`] = macs.map((mac, i) => ({ '.id': `*${i}A`, user: bought['name']!, address: `10.5.50.${i + 9}`, 'mac-address': mac, uptime, 'bytes-in': '1', 'bytes-out': '2' }));
        return access.watchConnections();
      };
      await endsIn(20 * 60);
      await online('1h30m');
      expect(await warned()).toEqual([]);
      // Off the Wi-Fi with 15 minutes left, the time doesn't run.
      bought['uptime'] = '1h45m';
      await online('0s', []);
      expect(await warned()).toEqual([]);
      // Two phones use it twice as fast: 28 minutes are 14 for both.
      bought['uptime'] = '1h30m';
      await online('1m', [MAC, 'AA:BB:CC:00:11:33']);
      expect(await warned()).toEqual([expect.stringContaining('Restam cerca de 15 minutos do seu plano de 2 horas.')]);

      // Not connected, but the day to use the rest is ending.
      await db.query(`UPDATE guest_purchases SET warning = 'waiting'`);
      await online('0s', []);
      await endsIn(15);
      expect((await warned()).at(-1)).toContain('Restam cerca de 15 minutos do prazo para usar o seu plano de 2 horas.');
      // Nothing left to use: no warning about the deadline.
      await db.query(`UPDATE guest_purchases SET warning = 'waiting'`);
      await db.query(`UPDATE guest_accesses SET left_seconds = 0`);
      expect(await warned()).toHaveLength(2);
    });

    it('is not for short plans, nor where the texts do not mention it', async () => {
      await connectWhatsApp();
      await db.query(`UPDATE hotspot_plans SET minutes = 20`);
      await paid();
      expect(await kept()).toBeNull();
      await db.query(`UPDATE guest_purchases SET warning = 'waiting'`);
      await db.query(`UPDATE guest_portals SET config = config - 'pix_warn'`);
      await endsIn(15);
      expect(await warned()).toEqual([]);
      expect((await api('get', '/')).body.config.pix_warn).toBe(false);
    });
  });

  it('sends nothing when it is turned off', async () => {
    await connectWhatsApp();
    await paid({ pix_whatsapp: false });
    await sendVouchers();
    expect(sent).toEqual([]);
  });

  it('believes only an answer about this sale and this amount', async () => {
    const sale = (await buy(await open(), GUEST)).body.page as string;
    const order = orders.get('ORD1')!;
    for (const wrong of [{ external_reference: 'outra' }, { total_amount: '0.01' }, { status_detail: 'waiting_capture' }, { status: 'novidade' }]) {
      const right = { ...order };
      Object.assign(order, { status: 'processed', status_detail: 'accredited' }, wrong);
      expect(await state(sale)).toBe('pending');
      Object.assign(order, right);
    }
    mpUp = false;
    expect(await state(sale)).toBe('pending');
    mpUp = true;
    order.status = 'expired';
    expect(await state(sale)).toBe('over');
    expect((await go(sale, 'navegar')).status).toBe(409);
    expect((await request(guests).get(sale)).text).toContain('Este Pix venceu');
    expect(router.rows(`${HS}/user`)).toEqual([]);
  });

  it('lets the phone in from here when the router sees it', async () => {
    const page = await open();
    const sale = (await buy(page, GUEST)).body.page as string;
    router.rows(`${HS}/host`).push({ '.id': '*H', 'mac-address': MAC, address: '10.5.50.7', 'to-address': '10.5.50.7' });
    expect((await go(sale, 'navegar')).body.go).toBe(`https://wifi.exemplo.com.br${sale}?livre=1`);
    const [pay] = router.rows(`${HS}/active`);
    expect(pay).toMatchObject({ address: '10.5.50.7', 'mac-address': MAC, user: expect.stringMatching(/^p-/) });
    expect((await go(sale, 'navegar')).status).toBe(200);
    expect(router.rows(`${HS}/active`)).toHaveLength(1);
    expect(router.rows(`${HS}/active`)[0]!['user']).not.toBe(pay!['user']);
    Object.assign(orders.get('ORD1')!, { status: 'processed', status_detail: 'accredited' });
    expect(await state(sale)).toBe('ready');
    // Paid while online to pay: not in with the code yet.
    expect((await request(guests).get(`${sale}?livre=1`)).text).toContain('Entrar na internet');
    expect((await go(sale, 'entrar')).body.go).toBe(`https://wifi.exemplo.com.br${sale}?dentro=1`);
    expect(router.rows(`${HS}/active`)).toEqual([expect.objectContaining({ user: router.rows(`${HS}/user`).at(-1)!['name'] })]);
    expect((await request(guests).get(`${sale}?dentro=1`)).text).toContain('Você está na internet');
  });

  it('limits the minutes to pay, asks for the e-mail, and does not charge twice', async () => {
    const page = await open();
    expect((await buy(page, { ...GUEST, email: 'marina' })).body.error).toMatch(/E-mail inválido/);
    expect((await buy(page, { ...GUEST, plan: plan + 1 })).status).toBe(409);
    expect((await buy(page, { ...GUEST, link: 'https://golpe.example/login' })).status).toBe(400);
    expect(orders.size).toBe(0);
    const voucher = await request(guests).post(`${page}/entrar`).send({ kind: 'voucher', code: 'ABCD-2345', link: LINK, mac: MAC, ...GUEST });
    // Registered with a voucher: no e-mail was kept, so buying asks for it.
    expect((await buy(page, {}, cookieOf(voucher))).status).toBe(400);
    const r = await buy(page, GUEST, cookieOf(voucher));
    expect((await buy(page, {}, cookieOf(voucher))).body.page).toBe(r.body.page);
    expect(orders.size).toBe(1);
    const tries = [];
    for (let i = 0; i < 4; i++) tries.push((await go(r.body.page, 'navegar')).status);
    expect(tries).toEqual([200, 200, 200, 200]);
    // Each one ends the one before: one person never holds two.
    expect(router.rows(`${HS}/user`).filter((u) => u['disabled'] !== 'yes')).toHaveLength(1);
    await open({ pix_times: 5 });
    expect((await go(r.body.page, 'navegar')).status).toBe(200);
    expect((await go(r.body.page, 'navegar')).status).toBe(409);
    mpUp = false;
    const other = (await db.queryOne<{ id: number }>(`INSERT INTO hotspot_plans (name, price_cents, minutes) VALUES ('Uma hora', 300, 60) RETURNING id`))!.id;
    expect((await buy(page, { plan: other }, cookieOf(voucher))).status).toBe(503);
  });

  it('keeps the sale as it was, without the buyer, after the registration is gone', async () => {
    await buy(await open(), GUEST);
    await db.query(`UPDATE hotspot_plans SET price_cents = 9999, name = 'Outro'`);
    await db.query(`DELETE FROM guest_registrations`);
    const row = (await db.queryOne(`SELECT * FROM guest_purchases`))!;
    expect(row).toMatchObject({ amount_cents: 890, plan: { name: 'Um dia', minutes: 1440 }, registration_id: null, place: 'r' });
    expect(JSON.stringify(row)).not.toMatch(/marina/i);
  });

  it('shows only what is for sale here, with the law\'s words in the texts', async () => {
    const page = await open();
    expect((await request(guests).get(`${page}/termos`)).text).toMatch(/Quem vende é Pousada Exemplo Ltda[\s\S]*Rua das Flores[\s\S]*7 dias/);
    expect((await request(guests).get(`${page}/privacidade`)).text).toContain('Mercado Pago');
    await db.query(`UPDATE hotspot_plans SET all_routers = FALSE`);
    expect((await request(guests).get(page)).text).not.toContain('data-plan=');
    expect((await buy(page, GUEST)).status).toBe(409);
    const save = async (over: object) => (await api('put', '/', { config: await config(over), enabled: true, reviewed: true })).body.error;
    expect(await save({ seller_address: '' })).toMatch(/endereço de quem vende/);
    expect(await save({ gateway_id: null })).toMatch(/Escolha a conta/);
    expect(await save({ gateway_id: gateway + 1 })).toMatch(/não existe mais/);
    await open({ pix: false, gateway_id: null });
    expect((await request(guests).get(`${page}/termos`)).text).not.toContain('Quem vende é');
  });

  it('lets only a fleet administrator say who receives the money', async () => {
    const off = await config({ pix: false, gateway_id: null });
    await api('put', '/', { config: off, enabled: false });
    currentUser = { userId: 2, username: 'bia', role: 'admin', siteRoles: { 1: 'admin' } };
    expect((await request(app).get('/p').query({ deviceId })).body.gateways ?? null).toBeNull();
    const { parseConfig } = require('../../services/guestPortal/config');
    expect(parseConfig(off).pix).toBe(false);
    currentUser = { userId: 1, username: 'ana', role: 'admin' };
    expect((await api('get', '/')).body.gateways).toEqual([{ id: gateway, name: 'Conta', test: true }]);
    await open();
    const { removeGateway } = require('../../services/payments/gateways');
    await expect(removeGateway(gateway)).rejects.toThrow(/recebe o Pix de r/);
  });

  it('lists the sales with totals, and sees what was given back', async () => {
    app.use('/pay', require('../hotspotPayments').default);
    const search = async (body: object = {}) => (await request(app).post('/pay/search').send({ test: true, ...body })).body;
    const sale = await paid();
    const { registration_id } = (await db.queryOne<{ registration_id: number }>(`SELECT registration_id FROM guest_purchases`))!;
    const number = sale.split('/').at(-1)!.slice(0, 8);
    const first = await search();
    expect(first.rows).toEqual([expect.objectContaining({ number, state: 'paid', plan: 'Um dia', place: 'r', amount_cents: 890, external_id: 'ORD1', gateway: 'Conta' })]);
    expect(first.totals).toEqual({ matching: 1, paid: 1, paid_cents: 890, refunded_cents: 0, pending: 0, others: 0 });
    expect(JSON.stringify(first)).not.toMatch(/marina|529982/i);
    expect(await search({ test: false })).toMatchObject({ rows: [], totals: { paid: 0, others: 1 } });
    for (const [filter, found] of [[{ text: number }, 1], [{ text: 'ord1' }, 1], [{ text: first.rows[0].code }, 1], [{ text: '%' }, 0], [{ state: 'pending' }, 0],
      [{ device_id: deviceId + 1 }, 0], [{ to: new Date(Date.now() - 6e4).toISOString() }, 0], [{ from: new Date(Date.now() - 6e4).toISOString() }, 1]] as const) {
      expect([filter, (await search(filter)).rows.length]).toEqual([filter, found]);
    }
    expect((await request(app).post('/pay/search').send({ state: 'x' })).status).toBe(400);

    const order = orders.get('ORD1')!;
    const check = async () => (await request(app).post(`/pay/${first.rows[0].id}/check`)).body;
    Object.assign(order, { status_detail: 'partially_refunded' });
    (order.transactions as Record<string, unknown>).refunds = [{ amount: '4.00', status: 'processed' }];
    expect(await check()).toMatchObject({ state: 'paid', refunded_cents: 400 });
    Object.assign(order, { status: 'refunded', status_detail: 'refunded' });
    const { checkRefunds } = require('../../services/hotspotPayments');
    await checkRefunds();
    expect((await search()).totals.refunded_cents).toBe(400);
    await db.query(`UPDATE guest_purchases SET paid_at = NOW() - INTERVAL '2 days'`);
    await checkRefunds();
    expect((await search({ state: 'refunded' })).totals).toMatchObject({ paid: 1, refunded_cents: 890 });
    mpUp = false;
    expect((await request(app).post(`/pay/${first.rows[0].id}/check`)).status).toBe(502);

    expect((await api('get', `/registrations/${registration_id}`)).body.purchases).toEqual([expect.objectContaining({ number, state: 'refunded' })]);

    // The totals are of every page, and the pages are of the state asked for. A file has them all.
    await db.query(`INSERT INTO guest_purchases (public_id, provider, test, place, plan, amount_cents, link, expires_at, status)
      SELECT 'p' || n, provider, test, place, plan, amount_cents, link, NOW() + INTERVAL '1 hour', 'pending' FROM guest_purchases, generate_series(1, 45) n`);
    const page = async (body: object) => { const r = await search(body); return [r.page, r.rows.length, r.totals.matching, r.totals.paid]; };
    expect(await page({})).toEqual([1, 20, 46, 1]);
    expect(await page({ page: 3 })).toEqual([3, 6, 46, 1]);
    expect(await page({ page: 3, state: 'pending' })).toEqual([3, 5, 45, 1]);
    expect(await page({ page: 99, size: 50 })).toEqual([1, 46, 46, 1]);
    expect(await page({ page: -1, size: 7 })).toEqual([1, 20, 46, 1]);
    expect((await search({ all: true, page: 2 })).rows).toHaveLength(46);
    // What became of them. A charge is of the day it was made there, and one from before is compared.
    const overview = async (body: object = {}) => request(app).post('/pay/overview').send({ test: true, bucket: 'day', time_zone: 'America/Cuiaba', ...body });
    await db.query(`UPDATE guest_purchases SET created_at = '2026-02-01T02:00:00Z', paid_at = '2026-02-01T02:01:30Z' WHERE status = 'paid'`);
    await db.query(`UPDATE guest_purchases SET created_at = '2026-02-02T12:00:00Z', expires_at = '2026-02-02T12:30:00Z' WHERE public_id IN ('p1', 'p2')`);
    await db.query(`DELETE FROM guest_purchases WHERE created_at > '2026-03-01'`);
    const refunded = { name: 'refunded', count: 1, cents: 890, refunded_cents: 890 };
    const expired = { name: 'expired', count: 2, cents: 1780, refunded_cents: 0 };
    expect((await overview()).body).toEqual({ states: [expired, refunded], wait_seconds: 90, previous: null, others: 0,
      series: [{ name: '2026-01-31', paid: 1, unpaid: 0, paid_cents: 890 }, { name: '2026-02-02', paid: 0, unpaid: 2, paid_cents: 0 }] });
    expect((await overview({ from: '2026-02-02T00:00:00Z', previous_from: '2026-01-31T00:00:00Z', previous_to: '2026-02-02T00:00:00Z' })).body)
      .toMatchObject({ states: [expired], wait_seconds: null, previous: { states: [refunded], wait_seconds: 90 } });
    expect((await overview({ test: false })).body).toEqual({ states: [], wait_seconds: null, previous: null, series: [], others: 3 });
    expect((await overview({ bucket: 'x' })).status).toBe(400);
    expect((await search()).rows).toHaveLength(3);
    await db.query(`INSERT INTO guest_purchases (public_id, provider, test, place, plan, amount_cents, link, expires_at, status)
      SELECT 'q' || n, provider, test, place, plan, amount_cents, link, NOW() + INTERVAL '1 hour', 'pending' FROM guest_purchases, generate_series(1, 43) n WHERE public_id = 'p1'`);
    const seen = [1, 2, 3].map((n) => search({ page: n }));
    expect(new Set((await Promise.all(seen)).flatMap((r) => r.rows.map((p: { id: number }) => p.id))).size).toBe(46);
    currentUser = { userId: 2, username: 'bia', role: 'viewer' };
    expect((await request(app).post('/pay/search').send({})).status).toBe(403);
    expect((await request(app).post('/pay/overview').send({})).status).toBe(403);
  });

  it('adds up gross, fee, refunds and net, by day, router and plan', async () => {
    const pay = express();
    pay.use(express.json());
    pay.use('/pay', require('../hotspotPayments').default);
    const ask = async (body: object = {}) => request(pay).post('/pay/finance').send({ test: true, bucket: 'day', time_zone: 'America/Cuiaba', ...body });
    const { checkFees, checkRefunds } = require('../../services/hotspotPayments');
    const again = () => db.query(`UPDATE guest_purchases SET fee_checked_at = NULL`);
    await paid();
    const reference = (orders.get('ORD1')!).external_reference as string;

    // Not said yet: the sale is counted, and so is the missing fee.
    await checkFees();
    expect((await ask()).body.totals).toEqual({ sales: 1, gross_cents: 890, fee_cents: 0, refunded_cents: 0, net_cents: 890, no_fee: 1, others: 0 });
    // Somebody else's payment, or another amount, never counts.
    payments.push({ id: 77, external_reference: 'other', status: 'approved', transaction_amount: 8.9, fee_details: [{ amount: 5 }] },
      { id: 78, external_reference: reference, status: 'approved', transaction_amount: 9.9, fee_details: [{ amount: 5 }] });
    ((orders.get('ORD1')!.transactions as { payments: Record<string, unknown>[] }).payments[0]!).reference_id = '77';
    await again(); await checkFees();
    expect((await ask()).body.totals.no_fee).toBe(1);
    // Found by our reference, and the fee taken from the net amount.
    payments.push({ id: 79, external_reference: reference, status: 'approved', transaction_amount: 8.9, fee_details: [], transaction_details: { net_received_amount: 8.81 } });
    await again(); await checkFees();
    const sold = { sales: 1, gross_cents: 890, fee_cents: 9, refunded_cents: 0, net_cents: 881, no_fee: 0 };
    expect((await ask()).body).toMatchObject({ totals: { ...sold, others: 0 }, previous: null, plans: [{ name: 'Um dia', ...sold }], places: [{ name: 'r', ...sold }] });

    // Late on the 31st there is already the 1st in UTC.
    await db.query(`UPDATE guest_purchases SET paid_at = '2026-02-01T02:00:00Z'`);
    for (const [bucket, name] of [['day', '2026-01-31'], ['week', '2026-01-26'], ['month', '2026-01']]) expect((await ask({ bucket })).body.series).toEqual([{ name, ...sold }]);
    expect((await ask()).body.hours).toEqual([{ name: '22', ...sold }]);
    expect((await ask({ from: '2026-02-01T04:00:00Z', previous_from: '2026-01-01T04:00:00Z', previous_to: '2026-02-01T04:00:00Z' })).body).toMatchObject({ totals: { sales: 0 }, previous: sold });
    expect((await ask({ from: '2026-02-01T04:00:00Z' })).body).toMatchObject({ totals: { sales: 0, net_cents: 0 }, series: [], plans: [], places: [], hours: [] });
    expect((await ask({ test: false })).body.totals).toMatchObject({ sales: 0, others: 1 });
    expect((await request(pay).post('/pay/search').send({ test: true, by_payment: true, to: '2026-02-01T04:00:00Z' })).body.rows).toEqual([expect.objectContaining({ fee_cents: 9 })]);
    for (const bad of [{ bucket: 'x' }, { bucket: 'constructor' }, { previous_from: 'x' }, { time_zone: "UTC'" }, { time_zone: null }]) expect((await ask(bad)).status).toBe(400);

    // Given back whole, with the fee: found by the number in the order this time.
    Object.assign(orders.get('ORD1')!, { status: 'refunded', status_detail: 'refunded' });
    ((orders.get('ORD1')!.transactions as { payments: Record<string, unknown>[] }).payments[0]!).reference_id = '79';
    Object.assign(payments[2]!, { status: 'refunded', transaction_amount_refunded: 8.9, fee_details: [{ type: 'mercadopago_fee', amount: 0, fee_payer: 'collector' }] });
    await db.query(`UPDATE guest_purchases SET paid_at = NOW() - INTERVAL '20 days', refund_checked_at = NOW() - INTERVAL '1 day'`);
    await checkRefunds();
    expect((await ask()).body.totals.refunded_cents).toBe(0);
    await db.query(`UPDATE guest_purchases SET refund_checked_at = NOW() - INTERVAL '8 days'`);
    await checkRefunds();
    expect((await ask()).body.totals).toMatchObject({ gross_cents: 890, refunded_cents: 890, fee_cents: 0, net_cents: 0 });
    currentUser = { userId: 2, username: 'bia', role: 'viewer' };
    expect((await ask()).status).toBe(403);
  });

  it('clears the router of what ended', async () => {
    const sale = (await buy(await open(), GUEST)).body.page as string;
    await go(sale, 'navegar');
    Object.assign(orders.get('ORD1')!, { status: 'processed', status_detail: 'accredited' });
    await state(sale);
    router.rows(`${HS}/user`).push({ '.id': '*Z', name: 'ABCD-2345', comment: 'voucher' });
    await db.query(`UPDATE hotspot_vouchers SET expired_at = NOW() - INTERVAL '2 days'`);
    await access.watchConnections();
    expect(router.rows(`${HS}/user`).map((u) => u['name'])).toEqual(['ABCD-2345']);
  });
});
