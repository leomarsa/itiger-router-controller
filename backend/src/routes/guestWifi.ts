import { Router, Request, Response } from 'express';
import { deviceSiteAccess, deviceIdQuery } from '../utils/siteAccess';
import { deviceWriteLock, deviceIdFromQuery } from '../services/changeGuard/deviceLock';
import { withGuardedChange } from '../services/changeGuard/guardedRoute';
import { query, queryOne } from '../config/database';
import { requireAuth, requireWrite } from '../middleware/auth';
import { canSeeDeviceSecrets, maskSecretsForReadOnly, SECRET_MASK } from '../utils/redactSecrets';
import { generateCode, isVoucher, maskVouchersForReadOnly } from '../utils/voucherCodes';
import { isIsolated } from '../utils/guestIsolation';
import { forgetVoucher, saveVouchers, vouchersOf, type VoucherMode } from '../services/guestVouchers';
import { forgetReading, hotspotsOnline, takeOffline } from '../services/hotspotOnline';
import { hotspotEnabled } from '../middleware/hotspotEnabled';
import { activeSite } from '../middleware/site';
import { applyKit } from '../services/routerKit/apply';
import { HOTSPOT, planKit, type KitOptions } from '../services/routerKit/plan';
import { installPages } from '../services/guestPortal/routerPages';
import { portalOf, portalSettings } from '../services/guestPortal/store';
import { DeviceCollector, DeviceRow } from '../services/mikrotik/DeviceCollector';

const router = Router();
router.use(requireAuth);
// A site-scoped account only reaches devices in its own sites, with its role there (P1-7).
router.use(deviceSiteAccess(deviceIdQuery));
router.use(hotspotEnabled);
// Viewers and read-only tokens never receive device secrets (Wi-Fi keys,
// WireGuard private keys, SNMP communities, hotspot passwords).
router.use(maskSecretsForReadOnly);
router.use(maskVouchersForReadOnly);
// One write at a time per device, so a Change Guard revert can't undo another write.
router.use(deviceWriteLock(deviceIdFromQuery));
// Whatever changes on a router, the list of who is online reads it again.
router.use((req, res, next) => {
  if (req.method !== 'GET') res.on('finish', () => forgetReading(requestDeviceId(req)));
  next();
});

async function getDevice(id: number): Promise<DeviceRow | null> {
  return queryOne<DeviceRow>(`SELECT * FROM devices WHERE id = $1`, [id]);
}

/** ?deviceId= or body.deviceId, as a number; 0 when missing. */
function requestDeviceId(req: Request): number {
  return parseInt(String(req.query.deviceId ?? (req.body as { deviceId?: number })?.deviceId ?? ''), 10) || 0;
}

// Run fn against a connected collector for ?deviceId= / body.deviceId
async function withDevice<T>(
  req: Request, res: Response,
  fn: (c: DeviceCollector) => Promise<T>
): Promise<T | undefined> {
  const deviceId = parseInt(String(req.query.deviceId ?? (req.body as { deviceId?: number })?.deviceId ?? ''), 10);
  if (!deviceId) { res.status(400).json({ error: 'deviceId is required' }); return undefined; }
  const device = await getDevice(deviceId);
  if (!device) { res.status(404).json({ error: 'Device not found' }); return undefined; }
  const collector = new DeviceCollector(device);
  try {
    await collector.connect();
    return await fn(collector);
  } catch (err) {
    res.status(502).json({ error: (err as Error).message });
    return undefined;
  } finally {
    collector.disconnect();
  }
}

// ─── Overview ────────────────────────────────────────────────────────────────

// GET /api/guest-wifi/overview?deviceId=
router.get('/overview', async (req, res) => {
  const result = await withDevice(req, res, async (c) => {
    const [servers, profiles, userProfiles, users, active, interfaces, ports, maxActive, rules, lists] = await Promise.all([
      c.getHotspotServers(), c.getHotspotProfiles(), c.getHotspotUserProfiles(),
      c.getHotspotUsers(), c.getHotspotActive(),
      c.getInterfacesLive().catch(() => [] as Record<string, string>[]),
      c.getBridgePorts(), c.getHotspotLimit(),
      c.getFirewallRules().catch(() => null), c.getAddressLists(),
    ]);
    return {
      servers: servers.map(s => ({
        ...s,
        // Left out when the firewall couldn't be read, so the page doesn't guess.
        ...(rules ? { isolated: String(isIsolated(s['name'], s['interface'], rules, lists)) } : {}),
      })),
      profiles, userProfiles, maxActive,
      userCount: users.length,
      activeCount: active.length,
      interfaces: interfaces
        .filter(i => /^(bridge|vlan|wifi|wlan|ether)/i.test(i['name'] || '') && i['disabled'] !== 'true')
        // A port inside a bridge can't run a hotspot of its own.
        .filter(i => !ports.some(p => p['interface'] === i['name'] && p['disabled'] !== 'true'))
        .map(i => ({ name: i['name'], type: i['type'] || '' })),
    };
  });
  if (result !== undefined) res.json(result);
});

// ─── Guided setup ─────────────────────────────────────────────────────────────

// POST /api/guest-wifi/setup
router.post('/setup', requireWrite, async (req, res) => {
  const { name, interfaceName, gatewayCidr, poolRange, dnsName, rateLimit } = req.body as Record<string, string>;
  const { ssid, vlanId, masquerade, isolate, skipIfConfigured } = req.body as {
    ssid?: { ssid?: string; passphrase?: string }; vlanId?: number; masquerade?: boolean; isolate?: boolean;
    /** Setting up several routers at once: leave one that has a hotspot alone. */
    skipIfConfigured?: boolean;
  };
  if (!name || !/^[a-z0-9-]{2,24}$/i.test(name)) { res.status(400).json({ error: 'name (2-24 alphanumeric/dash) is required' }); return; }
  if (!ssid?.ssid && !interfaceName) { res.status(400).json({ error: 'Provide a guest SSID to create, or an existing interfaceName' }); return; }
  if (ssid?.ssid && (ssid.ssid.length < 1 || ssid.ssid.length > 32)) { res.status(400).json({ error: 'SSID must be 1-32 characters' }); return; }
  if (ssid?.passphrase && ssid.passphrase.length < 8) { res.status(400).json({ error: 'Passphrase must be at least 8 characters (or empty for an open network)' }); return; }
  if (vlanId !== undefined && (!Number.isInteger(vlanId) || vlanId < 1 || vlanId > 4094)) { res.status(400).json({ error: 'vlanId must be 1-4094' }); return; }
  if (!/^\d{1,3}(\.\d{1,3}){3}\/\d{1,2}$/.test(gatewayCidr || '')) { res.status(400).json({ error: 'gatewayCidr must look like 10.5.50.1/24' }); return; }
  if (!/^\d{1,3}(\.\d{1,3}){3}-\d{1,3}(\.\d{1,3}){3}$/.test(poolRange || '')) { res.status(400).json({ error: 'poolRange must look like 10.5.50.10-10.5.50.254' }); return; }
  if (rateLimit && !/^\d+[kMG]?\/\d+[kMG]?$/.test(rateLimit)) { res.status(400).json({ error: 'rateLimit must look like 10M/10M (rx/tx)' }); return; }

  const deviceId = requestDeviceId(req);
  if (!deviceId) { res.status(400).json({ error: 'deviceId is required' }); return; }
  // Guarded (outside review P2-8): a hotspot on the interface the manager
  // arrives on puts it behind the hotspot's own firewall rules. Setup is several
  // steps, so the device gets longer before it would restore itself.
  await withGuardedChange(deviceId, req, res,
    {
      kind: 'hotspot.setup',
      summary: `Set up guest network '${name}'`,
      timeoutSec: 300,
      change: interfaceName ? { kind: 'path-object.change', name: interfaceName, what: 'Putting a hotspot on it' } : undefined,
    },
    async (c) => {
      if (skipIfConfigured && (await c.getHotspotServers()).length > 0) {
        throw new Error('This router already has a hotspot, so it was left as it is.');
      }
      return c.setupGuestNetwork({
        name: name.toLowerCase(), gatewayCidr, poolRange, dnsName, rateLimit,
        interfaceName: interfaceName || undefined,
        ssid: ssid?.ssid ? { ssid: ssid.ssid, passphrase: ssid.passphrase || undefined } : undefined,
        vlanId, masquerade: masquerade !== false, isolate: isolate !== false,
      });
    });
});

// ─── A router with no configuration ──────────────────────────────────────────

function kitOptions(body: unknown): Partial<KitOptions> {
  const { kit, ports, gateway, rate } = (body ?? {}) as Record<string, unknown>;
  const text = (v: unknown) => (typeof v === 'string' ? v.trim().slice(0, 64) : undefined);
  return {
    kit: kit === 'hex' || kit === 'rb4011' || kit === 'other' ? kit : undefined,
    ports: Array.isArray(ports) ? [...new Set(ports.filter((p): p is string => typeof p === 'string'))].slice(0, 64) : undefined,
    gateway: text(gateway), rate: text(rate),
  };
}

// POST /api/guest-wifi/kit/plan — what would be done, without touching the router
router.post('/kit/plan', requireWrite, async (req, res) => {
  const device = await getDevice(requestDeviceId(req));
  if (!device) { res.status(404).json({ error: 'Device not found' }); return; }
  const result = await withDevice(req, res, async (c) => planKit(await c.getKitInventory(device.ip_address), kitOptions((req.body as { options?: unknown }).options)));
  if (result !== undefined) res.json(result);
});

// POST /api/guest-wifi/kit — do it
router.post('/kit', requireWrite, async (req, res) => {
  const id = requestDeviceId(req);
  const device = await getDevice(id);
  if (!device) { res.status(404).json({ error: 'Device not found' }); return; }
  const options = kitOptions((req.body as { options?: unknown }).options);
  if (!options.kit || !options.ports || !options.gateway || options.rate === undefined) {
    res.status(400).json({ error: 'Confira a configuração antes de aplicar.' });
    return;
  }
  // The person types the router's name, so the wrong one is never configured by a slip.
  const typed = (req.body as { confirm_name?: unknown }).confirm_name;
  if (typeof typed !== 'string' || typed.trim().toLowerCase() !== device.name.trim().toLowerCase()) {
    res.status(400).json({ error: 'O nome digitado não é o desta RB. Nada foi alterado.' });
    return;
  }
  // Many steps on a router that may be far away: only on one that can restore itself.
  await withGuardedChange(id, req, res,
    { kind: 'hotspot.kit', summary: 'Configuração automática da RB', timeoutSec: 300, requireProtection: true },
    async (c) => {
      const plan = await applyKit(c, device.ip_address, options as KitOptions);
      const page = await guestPageFor(c, id);
      return { steps: plan.steps, page };
    });
});

/** The guests' page too, when it is ready; a problem with it doesn't undo a working hotspot. */
async function guestPageFor(c: DeviceCollector, id: number): Promise<'installed' | 'off' | 'failed'> {
  const [portal, { host }] = await Promise.all([portalOf(id), portalSettings()]);
  if (!portal?.enabled || !host) return 'off';
  try {
    const installed = await installPages(c, portal, host, HOTSPOT);
    await query(`UPDATE guest_portals SET router = $2, updated_at = NOW() WHERE id = $1`, [portal.id, JSON.stringify(installed)]);
    return 'installed';
  } catch (err) {
    console.warn('[kit] guest page not installed:', (err as Error).message);
    return 'failed';
  }
}

// ─── Vouchers (hotspot users) ─────────────────────────────────────────────────

// GET /api/guest-wifi/users?deviceId=
router.get('/users', async (req, res) => {
  const hide = !canSeeDeviceSecrets(req.user);
  const result = await withDevice(req, res, async (c) => {
    const [users, kept] = await Promise.all([c.getHotspotUsers(), vouchersOf(requestDeviceId(req))]);
    const deadlines = new Map(kept.map(v => [v.name, v]));
    return users.map(u => {
      const v = deadlines.get(u['name']);
      return {
        ...u,
        ...(hide && isVoucher(u) ? { name: SECRET_MASK } : {}),
        ...(v ? {
          voucher_mode: v.mode, voucher_seconds: v.valid_seconds, voucher_online_seconds: v.online_seconds,
          voucher_expires_at: v.expires_at, voucher_expired: v.expired_at !== null,
        } : {}),
      };
    });
  });
  if (result !== undefined) res.json(result);
});

/** Enough for an event; each voucher is one command to the router. */
const MAX_BATCH = 500;

// POST /api/guest-wifi/vouchers — batch-create voucher users
router.post('/vouchers', requireWrite, async (req, res) => {
  const { count, durationHours, dataCapMB, userProfile, validity, validUntil } = req.body as {
    count?: number; durationHours?: number; dataCapMB?: number; userProfile?: string;
    /** Absent means 'usage', what the API always did. */
    validity?: VoucherMode; validUntil?: string;
  };
  const n = Math.min(Math.max(parseInt(String(count ?? 1), 10) || 1, 1), MAX_BATCH);
  const mode = validity ?? 'usage';
  if (!['usage', 'first_login', 'until'].includes(mode)) {
    return res.status(400).json({ error: "validity must be 'usage', 'first_login' or 'until'" });
  }

  // Fractional limits are honoured, not floored (outside review C7): 1.5 h is
  // 90 minutes and 0.5 MB is 512 KiB, where they used to become 1 h and 0.
  const limit = (v: unknown): number | null | 'bad' => {
    if (v === undefined || v === null || v === '' || v === 0) return null;
    const x = Number(v);
    return Number.isFinite(x) && x > 0 ? x : 'bad';
  };
  const hours = limit(durationHours);
  const megabytes = limit(dataCapMB);
  if (hours === 'bad' || megabytes === 'bad') {
    return res.status(400).json({ error: 'Duration and data cap must be positive numbers, or left empty for no limit.' });
  }
  if (mode === 'first_login' && hours === null) {
    return res.status(400).json({ error: 'Say how many hours the vouchers last from the first login.' });
  }
  const until = mode === 'until' ? new Date(validUntil ?? '') : null;
  if (until && !(until.getTime() > Date.now() && until.getTime() < Date.now() + 366 * 86_400_000)) {
    return res.status(400).json({ error: 'The end date must be in the future, within a year.' });
  }
  const uptimeSec = until ? Math.ceil((until.getTime() - Date.now()) / 1000)
    : hours === null ? null : Math.max(1, Math.round(hours * 3600));
  if (uptimeSec !== null && uptimeSec > 366 * 86_400) {
    return res.status(400).json({ error: 'Vouchers can last a year at most.' });
  }
  const capBytes = megabytes === null ? null : Math.max(1, Math.round(megabytes * 1024 * 1024));

  const result = await withDevice(req, res, async (c) => {
    const existing = new Set((await c.getHotspotUsers()).map(u => u['name']));
    const batch = new Date().toISOString().slice(0, 16).replace('T', ' ');
    const codes: string[] = [];
    while (codes.length < n) {
      const code = generateCode();
      if (existing.has(code)) continue;
      existing.add(code);
      codes.push(code);
    }
    // The deadlines first: a voucher on the router without one would never end.
    await saveVouchers(requestDeviceId(req), codes, mode, uptimeSec, until);
    let created = 0;
    for (const code of codes) {
      const params: Record<string, string> = { name: code, comment: `voucher ${batch}` };
      if (userProfile) params['profile'] = userProfile;
      if (uptimeSec !== null) params['limit-uptime'] = `${uptimeSec}s`;
      if (capBytes !== null) params['limit-bytes-total'] = String(capBytes);
      try {
        await c.addHotspotUser(params);
      } catch (err) {
        // What was made is already on the router: hand those over and say it stopped.
        if (created === 0) throw err;
        return { created, codes: codes.slice(0, created), warning: `Only ${created} of ${n} vouchers were created: ${(err as Error).message}` };
      }
      created++;
    }
    return { created, codes };
  });
  if (result !== undefined) res.status(201).json(result);
});

// DELETE /api/guest-wifi/users/:id?deviceId=
router.delete('/users/:id', requireWrite, async (req, res) => {
  const result = await withDevice(req, res, async (c) => {
    const user = (await c.getHotspotUsers()).find(u => u['.id'] === req.params.id);
    await c.removeHotspotUser(req.params.id);
    if (user) await forgetVoucher(requestDeviceId(req), user['name']);
    return { ok: true };
  });
  if (result !== undefined) res.json(result);
});

// ─── Active sessions ──────────────────────────────────────────────────────────

// GET /api/guest-wifi/active?deviceId=
router.get('/active', async (req, res) => {
  const result = await withDevice(req, res, (c) => c.getHotspotActive());
  if (result !== undefined) res.json(result);
});

// DELETE /api/guest-wifi/active/:id?deviceId= — kick a guest
router.delete('/active/:id', requireWrite, async (req, res) => {
  const result = await withDevice(req, res, async (c) => {
    await c.disconnectHotspotActive(req.params.id);
    return { ok: true };
  });
  if (result !== undefined) res.json(result);
});

// GET /api/guest-wifi/online — every device marked for a hotspot in view, and who is on it
router.get('/online', async (req, res) => {
  res.json(await hotspotsOnline(req.user!, activeSite(req)));
});

// POST /api/guest-wifi/online/end — take a guest off, or end their login too (`block`)
router.post('/online/end', requireWrite, async (req, res) => {
  const { id, mac, block } = req.body as { id?: unknown; mac?: unknown; block?: unknown };
  if (typeof id !== 'string' || typeof mac !== 'string' || !id || !mac) { res.status(400).json({ error: 'Escolha o visitante na lista.' }); return; }
  const done = await withDevice(req, res, (c) => takeOffline(requestDeviceId(req), c, id, mac, block === true));
  if (done === false) res.status(409).json({ error: 'Este visitante já tinha saído. A lista foi atualizada.' });
  else if (done) res.json({ ok: true });
});

// ─── Walled garden ────────────────────────────────────────────────────────────

router.get('/walled-garden', async (req, res) => {
  const result = await withDevice(req, res, (c) => c.getWalledGarden());
  if (result !== undefined) res.json(result);
});

router.post('/walled-garden', requireWrite, async (req, res) => {
  const { dstHost, comment } = req.body as { dstHost?: string; comment?: string };
  if (!dstHost || !dstHost.trim()) { res.status(400).json({ error: 'dstHost is required' }); return; }
  const result = await withDevice(req, res, async (c) => {
    await c.addWalledGardenEntry(dstHost.trim(), comment);
    return { ok: true };
  });
  if (result !== undefined) res.status(201).json(result);
});

router.delete('/walled-garden/:id', requireWrite, async (req, res) => {
  const result = await withDevice(req, res, async (c) => {
    await c.removeWalledGardenEntry(req.params.id);
    return { ok: true };
  });
  if (result !== undefined) res.json(result);
});

// ─── Server enable/disable/remove ─────────────────────────────────────────────

// Guarded: enabling a hotspot server changes how its interface filters traffic.
router.put('/servers/:id', requireWrite, async (req, res) => {
  const { disabled } = req.body as { disabled?: boolean };
  const deviceId = requestDeviceId(req);
  if (!deviceId) { res.status(400).json({ error: 'deviceId is required' }); return; }
  await withGuardedChange(deviceId, req, res,
    { kind: 'hotspot.server.toggle', summary: `${disabled ? 'Disable' : 'Enable'} hotspot server` },
    async (c) => { await c.setHotspotServerDisabled(req.params.id, !!disabled); return { ok: true }; });
});

// PUT /api/guest-wifi/servers/:id/isolation — keep guests off private networks, or stop.
// A hotspot made before this existed only gets the rules when someone asks here.
router.put('/servers/:id/isolation', requireWrite, async (req, res) => {
  const enabled = (req.body as { enabled?: boolean }).enabled === true;
  const server = await withDevice(req, res, async (c) => ({ row: (await c.getHotspotServers()).find(s => s['.id'] === req.params.id) }));
  if (server === undefined) return;
  if (!server.row) { res.status(404).json({ error: 'Hotspot not found on this router' }); return; }
  const { name, interface: iface } = server.row;
  await withGuardedChange(requestDeviceId(req), req, res,
    {
      kind: 'hotspot.isolation',
      summary: `${enabled ? 'Isolate' : 'Stop isolating'} guests of '${name}'`,
      change: enabled ? { kind: 'path-object.change', name: iface, what: 'Isolating the guests on it' } : undefined,
    },
    async (c) => {
      if (enabled) await c.isolateGuests(name, iface); else await c.stopIsolatingGuests(name);
      return { ok: true };
    });
});

router.delete('/servers/:id', requireWrite, async (req, res) => {
  const deviceId = requestDeviceId(req);
  if (!deviceId) { res.status(400).json({ error: 'deviceId is required' }); return; }
  await withGuardedChange(deviceId, req, res, { kind: 'hotspot.server.remove', summary: 'Remove hotspot server' },
    async (c) => {
      const server = (await c.getHotspotServers()).find(s => s['.id'] === req.params.id);
      await c.removeHotspotServer(req.params.id);
      if (server) await c.stopIsolatingGuests(server['name']);
      return { ok: true };
    });
});

export default router;
