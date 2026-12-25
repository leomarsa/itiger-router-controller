import { Router, type Request, type Response } from 'express';
import { isIP } from 'net';
import { query, queryOne } from '../config/database';
import { requireAdmin, requireAuth, requireWrite, isSiteScoped } from '../middleware/auth';
import { activeSite, targetSite } from '../middleware/site';
import { rateLimitRedis } from '../middleware/rateLimitRedis';
import { roleAtLeast, roleInSite, roleOnDevice, strictId } from '../utils/siteAccess';
import { siteScopeByDevice } from '../utils/siteScope';
import { fieldLanguage, requestLanguage } from '../utils/language';
import { cgnatService, CgnatError, HANDSHAKE_FRESH_S, TUNNEL_PORT } from '../services/cgnat/service';
import { REMOVE_SCRIPT, englishScript, parseLanTarget, parsePublicHost } from '../services/cgnat/plan';

/** Routers behind CGNAT and temporary access to them (iTiger). */
const router = Router();
router.use(requireAuth);
router.use(fieldLanguage('last_error', 'problem'));

const enrollLimiter = rateLimitRedis({ windowSec: 60, max: 20, keyPrefix: 'cgnat-enroll' });
const accessLimiter = rateLimitRedis({ windowSec: 60, max: 20, keyPrefix: 'cgnat-access' });

function fail(res: Response, err: unknown): void {
  if (err instanceof CgnatError) { res.status(err.status).json({ error: err.message }); return; }
  console.error('[cgnat]', (err as Error).message);
  res.status(502).json({ error: 'O roteador não respondeu pelo túnel.' });
}

/** The site filter for routers, which may not be devices yet. */
function inScope(scope: ReturnType<typeof activeSite>): (siteId: number | null) => boolean {
  if (scope == null) return () => true;
  const ids = new Set(Array.isArray(scope) ? scope : [scope]);
  return (s) => s != null && ids.has(s);
}

// GET /api/cgnat
router.get('/', async (req, res) => {
  const server = await cgnatService.server();
  const rows = await query<{ site_id: number | null } & Record<string, unknown>>(
    `SELECT c.id, COALESCE(d.name, c.name) AS name, c.device_id, c.address, c.last_error, c.last_handshake, c.endpoint, c.created_at,
            COALESCE(d.site_id, c.site_id) AS site_id, s.name AS site_name, d.status, d.ros_version,
            (c.last_handshake > NOW() - make_interval(secs => ${HANDSHAKE_FRESH_S})) IS TRUE AS connected
       FROM cgnat_peers c LEFT JOIN devices d ON d.id = c.device_id LEFT JOIN sites s ON s.id = COALESCE(d.site_id, c.site_id)
      ORDER BY lower(COALESCE(d.name, c.name))`);
  const visible = inScope(activeSite(req));
  res.json({
    public_host: server.public_host, port: TUNNEL_PORT, problem: cgnatService.problem, remove_script: REMOVE_SCRIPT,
    client_ip: (req.ip ?? '').replace(/^::ffff:/, ''),
    peers: rows.filter((r) => visible(r.site_id)),
  });
});

// PUT /api/cgnat/settings
router.put('/settings', requireAdmin, async (req, res) => {
  const host = parsePublicHost((req.body as { public_host?: unknown }).public_host);
  if (!host) return res.status(400).json({ error: 'Informe um nome de domínio ou um IPv4, sem http:// e sem porta.' });
  await query(`UPDATE cgnat_server SET public_host = $1 WHERE id = 1`, [host]);
  res.json({ public_host: host });
});

const inLanguage = <T extends { script: string }>(req: Request, made: T): T =>
  (requestLanguage(req) === 'en' ? { ...made, script: englishScript(made.script) } : made);

// POST /api/cgnat/peers
router.post('/peers', requireWrite, enrollLimiter, async (req, res) => {
  const name = String((req.body as { name?: unknown }).name ?? '').trim();
  if (!name || name.length > 100) return res.status(400).json({ error: 'Dê um nome de até 100 caracteres ao roteador.' });
  const site = targetSite(req);
  if (!site.ok) return res.status(site.status).json({ error: site.error });
  try {
    const siteId = site.siteId ?? (await queryOne<{ id: number }>(`SELECT id FROM sites WHERE is_default ORDER BY id LIMIT 1`))?.id ?? null;
    res.status(201).json(inLanguage(req, await cgnatService.enroll({ name, siteId })));
  } catch (err) { fail(res, err); }
});

/** The router named in the path, when the caller may change it. */
async function peerFor(req: Parameters<typeof targetSite>[0], res: Response): Promise<number | null> {
  const id = strictId(req.params['id']);
  const row = id === null ? null : await queryOne<{ site_id: number | null }>(
    `SELECT COALESCE(d.site_id, c.site_id) AS site_id FROM cgnat_peers c LEFT JOIN devices d ON d.id = c.device_id WHERE c.id = $1`, [id]);
  const role = row && req.user ? (isSiteScoped(req.user) ? roleInSite(req.user, row.site_id) : req.user.role) : null;
  if (!role) { res.status(404).json({ error: 'Roteador não encontrado.' }); return null; }
  if (!roleAtLeast(role, 'operator')) { res.status(403).json({ error: 'Seu perfil não permite esta ação.' }); return null; }
  return id;
}

// POST /api/cgnat/peers/:id/script — new keys and a new script; the old ones stop working
router.post('/peers/:id/script', requireWrite, enrollLimiter, async (req, res) => {
  const id = await peerFor(req, res);
  if (id === null) return;
  try { res.json(inLanguage(req, await cgnatService.enroll({ id }))); } catch (err) { fail(res, err); }
});

// DELETE /api/cgnat/peers/:id — only one that never became a device; otherwise the device is deleted
router.delete('/peers/:id', requireWrite, async (req, res) => {
  const id = await peerFor(req, res);
  if (id === null) return;
  const row = await queryOne<{ device_id: number | null }>(`SELECT device_id FROM cgnat_peers WHERE id = $1`, [id]);
  if (row?.device_id != null) return res.status(409).json({ error: 'Exclua o equipamento na lista de equipamentos. O túnel é cortado junto.' });
  await cgnatService.remove(id);
  res.json({ success: true });
});

// GET /api/cgnat/access
router.get('/access', async (req, res) => {
  const scope = siteScopeByDevice(activeSite(req), 'a.device_id');
  res.json(await query(
    `SELECT a.id, a.device_id, d.name AS device_name, a.service, a.target, a.port, a.client_ip, a.created_at, a.expires_at, u.username
       FROM cgnat_access a JOIN devices d ON d.id = a.device_id LEFT JOIN users u ON u.id = a.user_id
      WHERE a.closed_at IS NULL AND a.port IS NOT NULL ${scope ? `AND ${scope}` : ''} ORDER BY a.id DESC`));
});

// POST /api/cgnat/access
router.post('/access', requireWrite, accessLimiter, async (req, res) => {
  const b = req.body as { device_id?: unknown; service?: unknown; host?: unknown; port?: unknown; web?: unknown; client_ip?: unknown; hours?: unknown };
  const deviceId = strictId(b.device_id);
  if (deviceId === null || !roleAtLeast(await roleOnDevice(req.user!, deviceId), 'operator')) {
    return res.status(404).json({ error: 'Equipamento não encontrado.' });
  }
  const clientIp = String(b.client_ip ?? '').trim();
  if (!isIP(clientIp)) return res.status(400).json({ error: 'Informe o IP que vai se conectar.' });
  const hours = Number(b.hours);
  if (!Number.isInteger(hours) || hours < 1 || hours > 12) return res.status(400).json({ error: 'A duração vai de 1 a 12 horas.' });
  const lan = b.service === 'lan' ? parseLanTarget(b.host, b.port) : null;
  if (b.service === 'lan' && !lan) return res.status(400).json({ error: 'Informe um IPv4 da rede interna e uma porta de 1 a 65535.' });
  try {
    res.status(201).json(await cgnatService.openAccess({
      deviceId, userId: req.user!.userId, service: String(b.service), lan, web: lan != null && b.web === true, clientIp, hours,
    }));
  } catch (err) { fail(res, err); }
});

// DELETE /api/cgnat/access/:id
router.delete('/access/:id', requireWrite, async (req, res) => {
  const id = strictId(req.params['id']);
  const row = id === null ? null : await queryOne<{ device_id: number }>(`SELECT device_id FROM cgnat_access WHERE id = $1`, [id]);
  if (!row || !roleAtLeast(await roleOnDevice(req.user!, row.device_id), 'operator')) return res.status(404).json({ error: 'Acesso não encontrado.' });
  await cgnatService.closeAccess(id!);
  res.json({ success: true });
});

export default router;
