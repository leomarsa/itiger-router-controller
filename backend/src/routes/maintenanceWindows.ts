import { Router, type Request } from 'express';
import { query } from '../config/database';
import { requireAuth, requireWrite, requireAdmin } from '../middleware/auth';
import { windowCovers } from '../utils/maintenance';
import { activeSite } from '../middleware/site';
import { siteScopeDevices } from '../utils/siteScope';

const router = Router();
router.use(requireAuth);

export interface MaintenanceWindow {
  id: number;
  name: string;
  device_ids: number[];
  start_at: string;
  end_at: string;
  recurring_cron: string | null;
  active: boolean;
  created_at: string;
}

/**
 * Whether a device is in a maintenance window right now. An empty device list
 * means every device, and repeating windows follow their cron in the
 * manager's time zone (utils/maintenance.ts).
 */
export async function isDeviceInMaintenance(deviceId: number): Promise<boolean> {
  const [windows, tz] = await Promise.all([
    query<MaintenanceWindow>(`SELECT * FROM maintenance_windows WHERE active = true`).catch(() => []),
    query<{ value: unknown }>(`SELECT value FROM app_settings WHERE key = 'app_timezone'`).catch(() => []),
  ]);
  const timeZone = typeof tz[0]?.value === 'string' ? tz[0].value : 'UTC';
  const now = new Date();
  return windows.some((w) => windowCovers(w, deviceId, now, timeZone));
}

/**
 * For an account limited to sites: the windows that cover one of its devices,
 * naming no others. A window with no devices listed covers them all.
 */
async function inOwnSites(req: Request, rows: MaintenanceWindow[]): Promise<MaintenanceWindow[]> {
  if (!req.user?.siteRoles) return rows;
  const own = new Set((await query<{ id: number }>(`SELECT id FROM devices WHERE ${siteScopeDevices(activeSite(req)) ?? 'FALSE'}`)).map((d) => d.id));
  return rows
    .map((w) => ({ ...w, device_ids: w.device_ids.filter((id) => own.has(id)), everyone: w.device_ids.length === 0 }))
    .filter((w) => w.everyone || w.device_ids.length > 0)
    .map(({ everyone: _everyone, ...w }) => w);
}

// GET /api/maintenance-windows
router.get('/', async (req, res) => {
  const rows = await query<MaintenanceWindow>(
    `SELECT * FROM maintenance_windows ORDER BY start_at DESC`
  );
  res.json(await inOwnSites(req, rows));
});

function validateWindow(startAt: string, endAt: string, cron?: string | null): string | null {
  const start = new Date(startAt).getTime();
  const end = new Date(endAt).getTime();
  if (Number.isNaN(start) || Number.isNaN(end)) return 'start_at and end_at must be valid dates';
  if (end <= start) return 'The window must end after it starts';
  if (cron && cron.trim().split(/\s+/).length !== 5) {
    return 'recurring_cron must have five fields (minute hour day month weekday)';
  }
  return null;
}

// POST /api/maintenance-windows (admin)
router.post('/', requireAdmin, async (req, res) => {
  const { name, device_ids, start_at, end_at, recurring_cron } = req.body as {
    name: string; device_ids: number[]; start_at: string; end_at: string; recurring_cron?: string;
  };
  if (!name?.trim() || !start_at || !end_at) {
    res.status(400).json({ error: 'name, start_at, and end_at are required' });
    return;
  }
  const invalid = validateWindow(start_at, end_at, recurring_cron);
  if (invalid) { res.status(400).json({ error: invalid }); return; }
  const rows = await query<MaintenanceWindow>(
    `INSERT INTO maintenance_windows (name, device_ids, start_at, end_at, recurring_cron)
     VALUES ($1, $2, $3, $4, $5) RETURNING *`,
    [name.trim(), device_ids ?? [], start_at, end_at, recurring_cron || null]
  );
  res.status(201).json(rows[0]);
});

// PUT /api/maintenance-windows/:id (admin)
router.put('/:id', requireAdmin, async (req, res) => {
  const { name, device_ids, start_at, end_at, recurring_cron, active } = req.body as Partial<MaintenanceWindow>;
  const rows = await query<MaintenanceWindow>(
    `UPDATE maintenance_windows SET
       name           = COALESCE($1, name),
       device_ids     = COALESCE($2, device_ids),
       start_at       = COALESCE($3, start_at),
       end_at         = COALESCE($4, end_at),
       recurring_cron = COALESCE($5, recurring_cron),
       active         = COALESCE($6, active)
     WHERE id = $7 RETURNING *`,
    [name, device_ids, start_at, end_at, recurring_cron, active, req.params.id]
  );
  if (!rows[0]) { res.status(404).json({ error: 'Not found' }); return; }
  res.json(rows[0]);
});

// DELETE /api/maintenance-windows/:id (admin)
router.delete('/:id', requireAdmin, async (req, res) => {
  await query(`DELETE FROM maintenance_windows WHERE id = $1`, [req.params.id]);
  res.json({ ok: true });
});

// GET /api/maintenance-windows/active — currently active windows (used by AlertService)
router.get('/active', requireWrite, async (req, res) => {
  const rows = await query<MaintenanceWindow>(
    `SELECT * FROM maintenance_windows WHERE active = true AND NOW() BETWEEN start_at AND end_at`
  );
  res.json(await inOwnSites(req, rows));
});

export default router;
