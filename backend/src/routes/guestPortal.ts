import { writeFile, rm } from 'fs/promises';
import { Router, type Request } from 'express';
import { query, queryOne } from '../config/database';
import { isSiteScoped, requireAdmin, requireAuth, requireSiteAdmin } from '../middleware/auth';
import { deviceIdQuery, deviceSiteAccess, guardIdParams, roleInSite } from '../utils/siteAccess';
import { withGuardedChange } from '../services/changeGuard/guardedRoute';
import { hotspotEnabled } from '../middleware/hotspotEnabled';
import { deviceIdFromQuery, deviceWriteLock } from '../services/changeGuard/deviceLock';
import { decrypt } from '../utils/crypto';
import { pageAt } from '../utils/paging';
import { DEFAULT_CONFIG, parseConfig, parseHost, parseLogo, PortalError } from '../services/guestPortal/config';
import { fontFile, guestPage } from '../services/guestPortal/page';
import { PAGES_VERSION } from '../services/guestPortal/routerPages';
import { listGateways } from '../services/payments/gateways';
import { SELLS } from '../services/payments/pix';
import { paymentsOf } from '../services/hotspotPayments';
import { listPlans } from '../services/hotspotPlans';
import { cpfHash, guestData, maskCpf, parseCpf, parseGuest, shortName, updateRegistration, type RegistrationRow, type RequestData } from '../services/guestPortal/registrations';
import { askAgain, readCertificate } from '../services/guestPortal/certificate';
import { installPages, removePages } from '../services/guestPortal/routerPages';
import { filledTexts, hasOldTexts, PORTAL_SETTINGS_KEY, portalOf, portalSettings, savePortal, type Portal } from '../services/guestPortal/store';
import { listUsage, usageOf } from '../services/guestPortal/usage';
import { activeSite } from '../middleware/site';
import { siteScopeDevices } from '../utils/siteScope';
import { ORGANIZATION_KEY, type Organization } from '../utils/organization';

/**
 * The guests' page as the panel sees it: how it looks, its texts, and the
 * registrations. Personal data is for administrators only, a list shows it
 * masked, and opening one leaves a line in the audit log.
 */
const router = Router();
router.use(requireAuth);
router.use(deviceSiteAccess(deviceIdQuery));
guardIdParams(router, ['id'], 'Cadastro não encontrado.');

// Read by nginx's entrypoint, which asks Let's Encrypt for the certificate.
const DOMAIN_FILE = '/certs/portal-domain';

router.get('/settings', async (_req, res) => {
  res.json({ ...await portalSettings(), certificate: await readCertificate() });
});

router.post('/settings/certificate', requireAdmin, async (_req, res) => {
  if (!(await portalSettings()).auto_certificate) throw new PortalError('Salve o domínio com o pedido do certificado ligado.');
  await askAgain();
  res.json({ ok: true });
});

router.put('/settings', requireAdmin, async (req, res) => {
  const body = req.body as { host?: unknown; auto_certificate?: unknown };
  const host = parseHost(body.host);
  const settings = { host, auto_certificate: body.auto_certificate === true && host !== '' };
  await query(
    `INSERT INTO app_settings (key, value, updated_at) VALUES ($1, $2, NOW())
     ON CONFLICT (key) DO UPDATE SET value = $2, updated_at = NOW()`, [PORTAL_SETTINGS_KEY, JSON.stringify(settings)]);
  try {
    if (settings.auto_certificate) await writeFile(DOMAIN_FILE, `${host.split(':')[0]}\n`, { mode: 0o600 });
    else await rm(DOMAIN_FILE, { force: true });
  } catch (e) {
    if (settings.auto_certificate) throw new PortalError(`Não foi possível pedir o certificado: ${(e as Error).message}`, 500);
  }
  res.json(settings);
});

const deviceId = (req: Request): number => {
  const id = deviceIdQuery(req);
  if (!id) throw new PortalError('Escolha o equipamento.');
  return id;
};
const needPortal = async (req: Request): Promise<Portal> => {
  const portal = await portalOf(deviceId(req));
  if (!portal) throw new PortalError('Este equipamento ainda não tem página do visitante.', 404);
  return portal;
};

const decidesMoney = (req: Request): boolean => req.user!.role === 'admin' && !isSiteScoped(req.user);

router.get('/', async (req, res) => {
  const id = deviceId(req);
  const [portal, settings] = await Promise.all([portalOf(id), portalSettings()]);
  // A first page starts with what Settings, Organization already knows.
  const org = portal ? null : (await queryOne<{ value: Organization }>(`SELECT value FROM app_settings WHERE key = $1`, [ORGANIZATION_KEY]))?.value;
  const config = portal?.config ?? {
    ...DEFAULT_CONFIG, controller: org?.legal_name ?? '', document: org?.country === 'BR' ? org.tax_id : '', contact: org?.email ?? '',
  };
  const counts = portal && req.user!.role === 'admin' ? await queryOne<{ registrations: number; requests: number }>(
    `SELECT (SELECT COUNT(*)::int FROM guest_registrations WHERE portal_id = $1) AS registrations,
            (SELECT COUNT(*)::int FROM guest_data_requests WHERE portal_id = $1 AND closed_at IS NULL) AS requests`, [portal.id]) : null;
  res.json({
    config, logo: portal?.logo ?? null, enabled: portal?.enabled ?? false, old_texts: portal !== null && await hasOldTexts(portal),
    router: portal?.router && { ...portal.router, old_pages: (portal.router.pages ?? 1) < PAGES_VERSION },
    // Who receives the money is the fleet admin's choice; for the others, null.
    gateways: decidesMoney(req) ? (await listGateways()).filter((g) => g.provider === SELLS).map(({ id: gateway, name, test }) => ({ id: gateway, name, test })) : null,
    // The code of a sale goes out by the same WhatsApp as the alerts.
    whatsapp: (await queryOne(`SELECT 1 FROM alert_channels WHERE type = 'evolution' AND enabled`)) !== null,
    url: portal && settings.host ? `https://${settings.host}/w/${portal.public_id}` : null, host: settings.host, counts,
  });
});

router.put('/', requireSiteAdmin, hotspotEnabled, async (req, res) => {
  const body = req.body as { config?: unknown; logo?: unknown; enabled?: unknown; reviewed?: unknown };
  const id = deviceId(req);
  if (!await queryOne(`SELECT 1 FROM devices WHERE id = $1`, [id])) throw new PortalError('Equipamento não encontrado.', 404);
  if (body.enabled === true && !(await portalSettings()).host) throw new PortalError('Informe primeiro o domínio da página do visitante.');
  const config = parseConfig(body.config);
  const before = (await portalOf(id))?.config;
  if (!decidesMoney(req) && (config.gateway_id !== (before?.gateway_id ?? null) || (config.pix && !before?.pix))) {
    throw new PortalError('Só o administrador geral liga a venda por Pix e escolhe a conta que recebe.', 403);
  }
  if (config.pix && config.gateway_id !== null && !(await listGateways()).some((g) => g.id === config.gateway_id && g.provider === SELLS)) {
    throw new PortalError('A conta escolhida não existe mais ou ainda não vende por Pix. Escolha outra.');
  }
  const portal = await savePortal(id, config, parseLogo(body.logo), body.enabled === true, body.reviewed === true, req.user!.username);
  res.json({ ok: true, enabled: portal.enabled });
});

/** The page as it would look, for a frame that runs no script. */
router.post('/preview', requireSiteAdmin, async (req, res) => {
  const body = req.body as { config?: unknown; logo?: unknown; step?: unknown };
  const config = parseConfig(body.config);
  const id = deviceId(req);
  const plans = config.pix ? (await listPlans()).filter((p) => p.active && (p.all_routers || p.device_ids.includes(id))) : [];
  const fontUrl = (k: string) => `data:font/woff2;base64,${fontFile(k)!.toString('base64')}`;
  res.json({
    html: guestPage(config, { nonce: '', logo: parseLogo(body.logo), base: '', fontUrl }, { registered: false, error: '', plans, step: body.step === 2 ? 2 : 1 })
      .replace(/<script src=.*?<\/script>|<noscript>.*?<\/noscript>/gs, '').replace(/ href="[^"]*"/g, ''),
    texts: filledTexts(config),
  });
});

// ─── On the router ───────────────────────────────────────────────────────────

router.post('/router', requireSiteAdmin, hotspotEnabled, deviceWriteLock(deviceIdFromQuery), async (req, res) => {
  const portal = await needPortal(req);
  const { host } = await portalSettings();
  if (!portal.enabled || !host) throw new PortalError('Ative e salve a página antes de colocá-la no roteador.');
  const server = String((req.body as { server?: unknown }).server ?? '');
  await withGuardedChange(portal.device_id, req, res, { kind: 'hotspot.portal', summary: `Página do visitante no hotspot '${server}'`, timeoutSec: 300 },
    async (c) => {
      const installed = await installPages(c, portal, host, server);
      await query(`UPDATE guest_portals SET router = $2, updated_at = NOW() WHERE id = $1`, [portal.id, JSON.stringify(installed)]);
      return { ok: true };
    });
});

router.delete('/router', requireSiteAdmin, deviceWriteLock(deviceIdFromQuery), async (req, res) => {
  const portal = await needPortal(req);
  if (!portal.router) { res.json({ ok: true }); return; }
  const installed = portal.router;
  await withGuardedChange(portal.device_id, req, res, { kind: 'hotspot.portal', summary: `Tirar a página do visitante do hotspot '${installed.server}'`, timeoutSec: 300 },
    async (c) => {
      await removePages(c, installed);
      await query(`UPDATE guest_portals SET router = NULL, updated_at = NOW() WHERE id = $1`, [portal.id]);
      return { ok: true };
    });
});

// ─── Registrations: administrators only, and on the record ───────────────────

/** A line in the audit log for looking, which GET requests otherwise don't leave. */
async function viewed(req: Request, entity: string, id: number | null, summary: string): Promise<void> {
  await query(
    `INSERT INTO audit_log (user_id, username, method, path, entity_type, entity_id, summary, ip_address, status_code)
     VALUES ($1, $2, 'VIEW', $3, $4, $5, $6, $7, 200)`,
    [req.user!.userId, req.user!.username, req.originalUrl.split('?')[0], entity, id, summary, (req.ip ?? '').replace(/^::ffff:/, '')]);
}


// A POST, so that a CPF being looked for never lands in an address or a server log.
router.post('/registrations/search', requireSiteAdmin, async (req, res) => {
  const portal = await needPortal(req);
  const { cpf, ...asked } = req.body as { cpf?: unknown; page?: unknown; size?: unknown };
  const hash = cpf ? await cpfHash(parseCpf(cpf)) : null;
  const found = 'r.portal_id = $1 AND ($2::text IS NULL OR r.cpf_hash = $2)';
  const { total } = (await queryOne<{ total: number }>(`SELECT COUNT(*)::int AS total FROM guest_registrations r WHERE ${found}`, [portal.id, hash]))!;
  const { page, limit, offset } = pageAt(asked, total);
  const rows = await query<RegistrationRow & { kind: string | null; online: boolean }>(
    `SELECT r.*, (SELECT a.kind FROM guest_accesses a WHERE a.registration_id = r.id ORDER BY a.id DESC LIMIT 1) AS kind,
            EXISTS (SELECT 1 FROM guest_accesses a JOIN guest_connections c ON c.access_id = a.id
                     WHERE a.registration_id = r.id AND c.ended_at IS NULL) AS online
       FROM guest_registrations r
      WHERE ${found}
      ORDER BY r.id DESC LIMIT ${limit} OFFSET ${offset}`, [portal.id, hash]);
  await viewed(req, 'guest_registration', null, hash ? 'Buscou cadastros de visitantes por CPF' : 'Abriu a lista de cadastros de visitantes');
  res.json({
    rows: rows.map((r) => {
      const d = guestData(r);
      return { id: r.id, name: shortName(d.name), cpf: maskCpf(d.cpf), kind: r.kind, online: r.online, created_at: r.created_at, last_access_at: r.last_access_at };
    }),
    page, total,
  });
});

// Over every router this account administers. A POST for the same reason.
router.post('/usage', async (req, res) => {
  const inScope = siteScopeDevices(activeSite(req), 'd');
  const devices = (await query<{ id: number; name: string; site_id: number | null; keeps: boolean }>(
    `SELECT d.id, d.name, d.site_id, COALESCE((p.config->>'keep_usage')::boolean, FALSE) AS keeps
       FROM devices d JOIN guest_portals p ON p.device_id = d.id WHERE d.hotspot_enabled${inScope ? ` AND ${inScope}` : ''} ORDER BY d.name, d.id`))
    .filter((d) => roleInSite(req.user!, d.site_id) === 'admin');
  const body = (req.body ?? {}) as Record<string, unknown>;
  const { byCpf, ...page } = await listUsage(devices.map((d) => d.id), body);
  // The page asks again by itself; only what a person did goes on the record.
  if (body.again !== true) await viewed(req, 'guest_registration', null, byCpf ? 'Buscou o histórico de uso de visitantes por CPF' : 'Abriu o histórico de uso dos visitantes');
  res.json({ ...page, routers: devices.map(({ id, name, keeps }) => ({ id, name, keeps })) });
});

const registration = async (req: Request, portal: Portal): Promise<RegistrationRow> => {
  const row = await queryOne<RegistrationRow>(`SELECT * FROM guest_registrations WHERE id = $1 AND portal_id = $2`, [req.params.id, portal.id]);
  if (!row) throw new PortalError('Cadastro não encontrado.', 404);
  return row;
};

router.get('/registrations/:id', requireSiteAdmin, async (req, res) => {
  const row = await registration(req, await needPortal(req));
  const [accesses, connections, text, purchases, usage] = await Promise.all([
    query(`SELECT kind, username, mac, created_at FROM guest_accesses WHERE registration_id = $1 ORDER BY id DESC LIMIT 200`, [row.id]),
    query(`SELECT c.mac, c.ip, c.started_at, c.last_seen_at, c.ended_at, c.downloaded::float8 AS downloaded, c.uploaded::float8 AS uploaded
             FROM guest_connections c JOIN guest_accesses a ON a.id = c.access_id
            WHERE a.registration_id = $1 ORDER BY c.id DESC LIMIT 1000`, [row.id]),
    queryOne(`SELECT id, created_at FROM guest_portal_texts WHERE id = $1`, [row.text_id]),
    paymentsOf(row.id),
    usageOf(deviceId(req), row.id),
  ]);
  await viewed(req, 'guest_registration', row.id, `Consultou o cadastro de visitante ${row.id}`);
  res.json({ id: row.id, data: guestData(row), accepted_at: row.created_at, accepted_ip: row.accepted_ip, text, last_access_at: row.last_access_at, accesses, connections, purchases, usage });
});

router.put('/registrations/:id', requireSiteAdmin, async (req, res) => {
  const row = await registration(req, await needPortal(req));
  await updateRegistration(row.id, parseGuest(req.body as Record<string, unknown>, true, 'if given'));
  res.json({ ok: true });
});

router.delete('/registrations/:id', requireSiteAdmin, async (req, res) => {
  const row = await registration(req, await needPortal(req));
  await query(`DELETE FROM guest_registrations WHERE id = $1`, [row.id]);
  res.json({ ok: true });
});

// ─── What guests ask about their data ────────────────────────────────────────

router.get('/requests', requireSiteAdmin, async (req, res) => {
  const portal = await needPortal(req);
  const rows = await query<{ data_encrypted: string; cpf_hash: string } & Record<string, unknown>>(
    `SELECT id, protocol, kind, data_encrypted, cpf_hash, due_at, created_at, closed_at, closed_by, answer
       FROM guest_data_requests WHERE portal_id = $1 ORDER BY closed_at IS NOT NULL, due_at LIMIT 200`, [portal.id]);
  await viewed(req, 'guest_data_request', null, 'Abriu os pedidos de visitantes sobre dados');
  res.json(rows.map(({ data_encrypted, cpf_hash: _hash, ...r }) => ({ ...r, data: JSON.parse(decrypt(data_encrypted)) as RequestData })));
});

router.put('/requests/:id', requireSiteAdmin, async (req, res) => {
  const portal = await needPortal(req);
  const answer = String((req.body as { answer?: unknown }).answer ?? '').trim().slice(0, 1000);
  if (answer.length < 3) throw new PortalError('Escreva o que foi respondido ao visitante.');
  const row = await queryOne(
    `UPDATE guest_data_requests SET closed_at = NOW(), closed_by = $3, answer = $4 WHERE id = $1 AND portal_id = $2 AND closed_at IS NULL RETURNING id`,
    [req.params.id, portal.id, req.user!.username, answer]);
  if (!row) throw new PortalError('Pedido não encontrado, ou já respondido.', 404);
  res.json({ ok: true });
});

export default router;
