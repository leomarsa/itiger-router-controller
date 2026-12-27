import { parseSiteDetails, SiteDetailsError } from '../utils/siteDetails';
import { Router } from 'express';
import { encryptionStatus, reencryptAll } from '../services/encryptedData';
import { encryptionKeyInfo, encryptionKeyMissing, rotateEncryptionKey, retireOldEncryptionKeys } from '../utils/secrets';
import { endAllSessions, forgetSessionAccount } from '../utils/sessionState';
import bcrypt from 'bcryptjs';
import { query, queryOne, transaction } from '../config/database';
import { requireAuth, requireAdmin, requireSettingsRead, canReadSettings } from '../middleware/auth';
import { netflowCollector } from '../services/netflow/NetflowCollector';
import { validatePassword } from '../utils/passwordPolicy';
import { OIDC_SETTINGS_KEY } from '../services/oidc/oidcConfig';
import { SMS_SETTINGS_KEY } from '../services/sms/config';
import { PORTAL_SETTINGS_KEY } from '../services/guestPortal/store';
import { AI_SETTINGS_KEY } from '../services/mcp/settings';
import { ORGANIZATION_KEY } from '../utils/organization';
import { isTimeFormat } from '../utils/timeFormat';
import { fieldLanguage, isLanguage, LANGUAGE_KEY } from '../utils/language';
import { BACKUP_CONCURRENCY_KEY, MAX_BACKUP_CONCURRENCY, isBackupConcurrency } from '../utils/fleetBackup';
import { FIREWALL_LOG_COLORS_KEY, FIREWALL_LOG_SERVICES_KEY, colorsError, servicesError } from '../utils/firewallLogSettings';

const router = Router();
router.use(requireAuth);

// Settings keys managed through their own dedicated (admin-only) endpoints and
// never exposed via this generic surface — the OIDC config holds an encrypted
// client secret and must only be read/written through /api/auth/oidc/config.
// The AI Connections settings hold an encrypted OAuth client secret the same way
// (GHSA-qm4w-hmcg-7rq9); they have their own admin-only endpoints too.
// The organization's record is checked field by field in /api/organization.
const PROTECTED_SETTING_KEYS = new Set<string>([OIDC_SETTINGS_KEY, AI_SETTINGS_KEY, ORGANIZATION_KEY, SMS_SETTINGS_KEY,
  // The guests' page has its own checks, and the key that finds a CPF again is a secret.
  PORTAL_SETTINGS_KEY, 'guest_portal_hash']);

// What a viewer or a site-limited account's pages need from the settings,
// and nothing else: those accounts see only their own account in Settings,
// not how the fleet is set up (backups, polling, Change Guard, schedules...).
// Fleet admins and operators read every setting.
const EVERYONE_SETTING_KEYS = new Set<string>([
  'maps_enabled', 'docs_link_enabled', 'update_check_enabled', 'time_format_default', 'firmware_update_channel',
  FIREWALL_LOG_SERVICES_KEY, FIREWALL_LOG_COLORS_KEY,
  'spectral_scan_enabled', 'spectral_scan_interval_hours', 'ap_scan_enabled', 'ap_scan_interval_hours',
  // The NetFlow page: an operator in a site turns NetFlow on for its devices
  // only once the collector's address is set, and sees where they send it.
  'netflow_enabled', 'netflow_collector_address', 'netflow_collector_port', 'netflow_version',
]);

// GET /api/settings
router.get('/', async (req, res) => {
  const all = canReadSettings(req.user);
  const settings = await query(`SELECT key, value FROM app_settings ORDER BY key`);
  const map: Record<string, unknown> = {};
  for (const s of settings as { key: string; value: unknown }[]) {
    if (PROTECTED_SETTING_KEYS.has(s.key)) continue;
    if (!all && !EVERYONE_SETTING_KEYS.has(s.key)) continue;
    map[s.key] = s.value;
  }
  res.json(map);
});

// PUT /api/settings
router.put('/', requireAdmin, async (req, res) => {
  const updates = req.body as Record<string, unknown>;
  if ('time_format_default' in updates && !isTimeFormat(updates['time_format_default'])) {
    return res.status(400).json({ error: 'time_format_default must be browser, 12h or 24h.' });
  }
  if (LANGUAGE_KEY in updates && !isLanguage(updates[LANGUAGE_KEY])) {
    return res.status(400).json({ error: 'language_default must be pt-BR or en.' });
  }
  // Change Guard is read on every protected change; refuse values it would misread.
  if ('change_guard_mode' in updates && !['binary', 'script'].includes(String(updates['change_guard_mode']))) {
    return res.status(400).json({ error: 'change_guard_mode must be binary or script.' });
  }
  if ('change_guard_timeout_sec' in updates) {
    const t = Number(updates['change_guard_timeout_sec']);
    if (!Number.isInteger(t) || t < 60 || t > 900) {
      return res.status(400).json({ error: 'change_guard_timeout_sec must be a whole number from 60 to 900.' });
    }
  }
  if ('change_guard_enabled' in updates && typeof updates['change_guard_enabled'] !== 'boolean') {
    return res.status(400).json({ error: 'change_guard_enabled must be true or false.' });
  }
  if (BACKUP_CONCURRENCY_KEY in updates && !isBackupConcurrency(updates[BACKUP_CONCURRENCY_KEY])) {
    return res.status(400).json({ error: `backup_concurrency must be a whole number from 1 to ${MAX_BACKUP_CONCURRENCY}.` });
  }
  // Firewall Logs names and colours (#415): every viewer's page reads them.
  if (FIREWALL_LOG_SERVICES_KEY in updates) {
    const err = servicesError(updates[FIREWALL_LOG_SERVICES_KEY]);
    if (err) return res.status(400).json({ error: err });
  }
  if (FIREWALL_LOG_COLORS_KEY in updates) {
    const err = colorsError(updates[FIREWALL_LOG_COLORS_KEY]);
    if (err) return res.status(400).json({ error: err });
  }
  for (const [key, value] of Object.entries(updates)) {
    if (PROTECTED_SETTING_KEYS.has(key)) continue;
    await query(
      `INSERT INTO app_settings (key, value, updated_at) VALUES ($1, $2, NOW())
       ON CONFLICT (key) DO UPDATE SET value = $2, updated_at = NOW()`,
      [key, JSON.stringify(value)]
    );
  }
  // Apply NetFlow listener changes immediately instead of waiting for the
  // collector's periodic settings reconcile.
  // Port names also name Traffic applications, so take them at once too.
  if (Object.keys(updates).some((k) => k.startsWith('netflow_') || k === FIREWALL_LOG_SERVICES_KEY)) {
    netflowCollector.reconcile().catch(() => {});
  }
  res.json({ message: 'Settings updated' });
});

// GET /api/settings/users
// ─── Per-site access (outside review P1-7) ──────────────────────────────────

type SiteRoleInput = { site_id: number; role: string };

/**
 * Validate `site_roles` from a request: undefined means "unchanged", an empty
 * list means fleet-wide access, otherwise each entry names an existing site
 * and one of the three roles.
 */
async function parseSiteRoles(raw: unknown): Promise<{ ok: true; value: SiteRoleInput[] | undefined } | { ok: false; error: string }> {
  if (raw === undefined) return { ok: true, value: undefined };
  if (raw === null) return { ok: true, value: [] };
  if (!Array.isArray(raw)) return { ok: false, error: 'site_roles must be a list of { site_id, role }' };
  const out: SiteRoleInput[] = [];
  const seen = new Set<number>();
  for (const e of raw as Array<Record<string, unknown>>) {
    const siteId = Number(e?.['site_id']);
    const role = String(e?.['role'] ?? '');
    if (!Number.isSafeInteger(siteId) || siteId <= 0) return { ok: false, error: 'site_roles: invalid site_id' };
    if (!['admin', 'operator', 'viewer'].includes(role)) return { ok: false, error: 'site_roles: role must be admin, operator or viewer' };
    if (seen.has(siteId)) return { ok: false, error: 'site_roles: a site is listed twice' };
    seen.add(siteId);
    out.push({ site_id: siteId, role });
  }
  if (out.length > 0) {
    const found = await query<{ id: number }>(`SELECT id FROM sites WHERE id = ANY($1::int[])`, [out.map((e) => e.site_id)]);
    if (found.length !== out.length) return { ok: false, error: 'site_roles: a site does not exist' };
  }
  return { ok: true, value: out };
}

type GroupRoleInput = { group_id: number; role: string };

/** Validate `group_roles` (#306) the same way as site_roles. */
async function parseGroupRoles(raw: unknown): Promise<{ ok: true; value: GroupRoleInput[] | undefined } | { ok: false; error: string }> {
  if (raw === undefined) return { ok: true, value: undefined };
  if (raw === null) return { ok: true, value: [] };
  if (!Array.isArray(raw)) return { ok: false, error: 'group_roles must be a list of { group_id, role }' };
  const out: GroupRoleInput[] = [];
  const seen = new Set<number>();
  for (const e of raw as Array<Record<string, unknown>>) {
    const groupId = Number(e?.['group_id']);
    const role = String(e?.['role'] ?? '');
    if (!Number.isSafeInteger(groupId) || groupId <= 0) return { ok: false, error: 'group_roles: invalid group_id' };
    if (!['admin', 'operator', 'viewer'].includes(role)) return { ok: false, error: 'group_roles: role must be admin, operator or viewer' };
    if (seen.has(groupId)) return { ok: false, error: 'group_roles: a group is listed twice' };
    seen.add(groupId);
    out.push({ group_id: groupId, role });
  }
  if (out.length > 0) {
    const found = await query<{ id: number }>(`SELECT id FROM site_groups WHERE id = ANY($1::int[])`, [out.map((e) => e.group_id)]);
    if (found.length !== out.length) return { ok: false, error: 'group_roles: a group does not exist' };
  }
  return { ok: true, value: out };
}

type Db = { query: (sql: string, params?: unknown[]) => Promise<unknown> };

/**
 * Replace a user's site and group roles; undefined leaves that list as it is.
 * Runs inside the caller's transaction, with the change to the account: an
 * account with no rows in either table is fleet-wide, so a half-made change
 * would open every site to an account meant to be limited.
 */
async function writeAccess(db: Db, userId: number, sites: SiteRoleInput[] | undefined, groups: GroupRoleInput[] | undefined): Promise<void> {
  if (sites !== undefined) {
    await db.query(`DELETE FROM user_site_roles WHERE user_id = $1`, [userId]);
    for (const r of sites) {
      await db.query(`INSERT INTO user_site_roles (user_id, site_id, role) VALUES ($1, $2, $3)`, [userId, r.site_id, r.role]);
    }
  }
  if (groups !== undefined) {
    await db.query(`DELETE FROM user_group_roles WHERE user_id = $1`, [userId]);
    for (const r of groups) {
      await db.query(`INSERT INTO user_group_roles (user_id, group_id, role) VALUES ($1, $2, $3)`, [userId, r.group_id, r.role]);
    }
  }
}

const ADMIN_ALL_SITES = 'Admins have access to every site. Choose Viewer or Operator to limit the account to particular sites.';

/**
 * The person's WhatsApp and email, both optional: undefined leaves one as it
 * is, blank clears it. The same rules as a device's contact.
 */
function parseContact(body: { whatsapp?: unknown; email?: unknown }): { ok: true; whatsapp?: string | null; email?: string | null } | { ok: false; error: string } {
  try {
    const d = parseSiteDetails({ contact_whatsapp: body.whatsapp, contact_email: body.email });
    return { ok: true, whatsapp: d.contact_whatsapp, email: d.contact_email };
  } catch (err) {
    if (err instanceof SiteDetailsError) return { ok: false, error: err.message };
    throw err;
  }
}

const emailTaken = async (email: string | null | undefined, exceptId: number): Promise<boolean> =>
  !!email && !!(await queryOne(`SELECT 1 FROM users WHERE lower(email) = lower($1) AND id <> $2`, [email, exceptId]));
const EMAIL_TAKEN = 'Este e-mail já está em outro usuário.';

/** First and last name, both optional: undefined leaves one as it is, blank clears it. */
function parseName(raw: unknown, label: string): { ok: true; value: string | null | undefined } | { ok: false; error: string } {
  if (raw === undefined) return { ok: true, value: undefined };
  if (raw !== null && typeof raw !== 'string') return { ok: false, error: `${label}: valor inválido.` };
  const name = (raw ?? '').replace(/\s+/g, ' ').trim();
  if (name.length > 60) return { ok: false, error: `${label}: no máximo 60 caracteres.` };
  return { ok: true, value: name || null };
}

const USER_COLUMNS = `u.id, u.username, u.first_name, u.last_name, u.email, u.whatsapp, u.role, u.auth_provider, u.created_at,
  (u.totp_enabled OR COALESCE(u.code_use = '2fa', FALSE)) AS second_factor,
  COALESCE(
    (SELECT json_agg(json_build_object('site_id', usr.site_id, 'site_name', s.name, 'role', usr.role) ORDER BY s.name)
       FROM user_site_roles usr JOIN sites s ON s.id = usr.site_id WHERE usr.user_id = u.id),
    '[]'::json) AS site_roles,
  COALESCE(
    (SELECT json_agg(json_build_object('group_id', ugr.group_id, 'group_name', g.name, 'role', ugr.role) ORDER BY g.name)
       FROM user_group_roles ugr JOIN site_groups g ON g.id = ugr.group_id WHERE ugr.user_id = u.id),
    '[]'::json) AS group_roles`;

router.get('/users', requireSettingsRead, async (_req, res) => {
  const users = await query(`SELECT ${USER_COLUMNS} FROM users u ORDER BY u.username`);
  res.json(users);
});

// POST /api/settings/users
router.post('/users', requireAdmin, async (req, res) => {
  const { username, password, role = 'viewer' } = req.body;
  if (!username || !password) {
    return res.status(400).json({ error: 'username and password required' });
  }
  const pwError = validatePassword(password);
  if (pwError) {
    return res.status(400).json({ error: pwError });
  }
  const validRoles = ['admin', 'operator', 'viewer'];
  if (!validRoles.includes(role)) {
    return res.status(400).json({ error: 'Invalid role. Must be admin, operator, or viewer' });
  }

  const siteRoles = await parseSiteRoles(req.body.site_roles);
  if (!siteRoles.ok) return res.status(400).json({ error: siteRoles.error });
  const groupRoles = await parseGroupRoles(req.body.group_roles);
  if (!groupRoles.ok) return res.status(400).json({ error: groupRoles.error });

  if (role === 'admin' && (siteRoles.value?.length || groupRoles.value?.length)) {
    return res.status(400).json({ error: ADMIN_ALL_SITES });
  }

  const contact = parseContact(req.body);
  if (!contact.ok) return res.status(400).json({ error: contact.error });
  const firstName = parseName(req.body.first_name, 'Nome');
  if (!firstName.ok) return res.status(400).json({ error: firstName.error });
  const lastName = parseName(req.body.last_name, 'Sobrenome');
  if (!lastName.ok) return res.status(400).json({ error: lastName.error });

  const existing = await queryOne(`SELECT id FROM users WHERE username = $1`, [username]);
  if (existing) return res.status(409).json({ error: 'Username already exists' });
  if (await emailTaken(contact.email, 0)) return res.status(409).json({ error: EMAIL_TAKEN });

  const hash = await bcrypt.hash(password, 12);
  const userId = await transaction(async (client) => {
    const { rows } = await client.query<{ id: number }>(
      `INSERT INTO users (username, password_hash, role, whatsapp, email, first_name, last_name) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
      [username, hash, role, contact.whatsapp ?? null, contact.email ?? null, firstName.value ?? null, lastName.value ?? null]
    );
    await writeAccess(client, rows[0].id, siteRoles.value, groupRoles.value);
    return rows[0].id;
  });
  const created = await queryOne(`SELECT ${USER_COLUMNS} FROM users u WHERE u.id = $1`, [userId]);
  return res.status(201).json(created);
});

// PUT /api/settings/users/:id - update role and/or reset password
router.put('/users/:id', requireAdmin, async (req, res) => {
  const userId = parseInt(req.params.id);
  const { role, password } = req.body;

  const existing = await queryOne<{ id: number; role: string; auth_provider: string }>(
    `SELECT id, role, auth_provider FROM users WHERE id = $1`,
    [userId]
  );
  if (!existing) return res.status(404).json({ error: 'User not found' });

  // Cannot demote yourself
  if (userId === req.user!.userId && role && role !== 'admin') {
    return res.status(400).json({ error: 'Cannot change your own role away from admin' });
  }
  const siteRoles = await parseSiteRoles(req.body.site_roles);
  if (!siteRoles.ok) return res.status(400).json({ error: siteRoles.error });
  const groupRoles = await parseGroupRoles(req.body.group_roles);
  if (!groupRoles.ok) return res.status(400).json({ error: groupRoles.error });
  // Nor limit yourself to particular sites or groups, which would end your fleet administration.
  if (userId === req.user!.userId && ((siteRoles.value?.length ?? 0) > 0 || (groupRoles.value?.length ?? 0) > 0)) {
    return res.status(400).json({ error: 'Cannot limit your own account to particular sites' });
  }

  const validRoles = ['admin', 'operator', 'viewer'];
  if (role && !validRoles.includes(role)) {
    return res.status(400).json({ error: 'Invalid role' });
  }
  if ((role || existing.role) === 'admin' && (siteRoles.value?.length || groupRoles.value?.length)) {
    return res.status(400).json({ error: ADMIN_ALL_SITES });
  }
  const contact = parseContact(req.body);
  if (!contact.ok) return res.status(400).json({ error: contact.error });
  const firstName = parseName(req.body.first_name, 'Nome');
  if (!firstName.ok) return res.status(400).json({ error: firstName.error });
  const lastName = parseName(req.body.last_name, 'Sobrenome');
  if (!lastName.ok) return res.status(400).json({ error: lastName.error });
  if (contact.email !== undefined && existing.auth_provider === 'oidc') {
    return res.status(400).json({ error: 'O e-mail deste usuário vem do SSO e não pode ser mudado aqui.' });
  }
  if (await emailTaken(contact.email, userId)) return res.status(409).json({ error: EMAIL_TAKEN });
  // Made an admin: any limit it had goes.
  const promoted = role === 'admin' && existing.role !== 'admin';

  let pwHash: string | null = null;
  if (password) {
    const pwError = validatePassword(password);
    if (pwError) {
      return res.status(400).json({ error: pwError });
    }
    pwHash = await bcrypt.hash(password, 12);
  }
  await transaction(async (client) => {
    if (role) await client.query(`UPDATE users SET role = $1 WHERE id = $2`, [role, userId]);
    if (pwHash) await client.query(`UPDATE users SET password_hash = $1 WHERE id = $2`, [pwHash, userId]);
    if (firstName.value !== undefined) await client.query(`UPDATE users SET first_name = $1 WHERE id = $2`, [firstName.value, userId]);
    if (lastName.value !== undefined) await client.query(`UPDATE users SET last_name = $1 WHERE id = $2`, [lastName.value, userId]);
    if (contact.whatsapp !== undefined) await client.query(`UPDATE users SET whatsapp = $1 WHERE id = $2`, [contact.whatsapp, userId]);
    if (contact.email !== undefined) await client.query(`UPDATE users SET email = $1 WHERE id = $2`, [contact.email, userId]);
    await writeAccess(client, userId, promoted ? [] : siteRoles.value, promoted ? [] : groupRoles.value);
  });
  // A new role or a reset password ends the account's existing sessions, so a
  // demoted or compromised account loses access now rather than within 24
  // hours (outside review P2-1). Changing your own ends yours too.
  if (pwHash || (role && role !== existing.role)) {
    await endAllSessions(userId);
  }

  // Applies from the user's next request, not after the session cache expires.
  forgetSessionAccount(userId);

  const updated = await queryOne(`SELECT ${USER_COLUMNS} FROM users u WHERE u.id = $1`, [userId]);
  return res.json(updated);
});

// POST /api/settings/users/:id/clear-second-factor - for someone who lost the
// phone or authenticator. Not for yourself: My Password asks for the password.
router.post('/users/:id/clear-second-factor', requireAdmin, async (req, res) => {
  const userId = Number(req.params.id);
  if (!Number.isInteger(userId)) return res.status(404).json({ error: 'User not found' });
  if (userId === req.user!.userId) return res.status(400).json({ error: 'Desligue o seu próprio segundo fator em Minha senha.' });
  const cleared = await query(
    `UPDATE users SET totp_enabled = FALSE, totp_secret = NULL, totp_pending_secret = NULL,
            code_phone = NULL, code_channel = NULL, code_use = NULL, backup_codes = NULL WHERE id = $1 RETURNING id`, [userId]);
  if (cleared.length === 0) return res.status(404).json({ error: 'User not found' });
  await endAllSessions(userId);
  forgetSessionAccount(userId);
  return res.json({ ok: true });
});

// ─── Encryption key (outside review P2-29) ───────────────────────────────────

async function encryptionOverview() {
  const locations = await encryptionStatus(true);
  const totals = locations.reduce(
    (t, l) => ({ current: t.current + l.current, old: t.old + l.old, unreadable: t.unreadable + l.unreadable }),
    { current: 0, old: 0, unreadable: 0 });
  const info = encryptionKeyInfo();
  const missing = encryptionKeyMissing();
  return {
    source: info.source === 'generated' ? 'persisted' : info.source,
    key_id: info.keyId,
    saved_previous_keys: info.savedPreviousKeys,
    env_previous_keys: info.envPreviousKeys,
    key_missing: missing,
    locations,
    totals,
    can_rotate: info.source !== 'env' && !missing && totals.unreadable === 0,
    // Old keys can go once nothing stored needs them.
    can_retire: info.savedPreviousKeys > 0 && totals.old === 0 && totals.unreadable === 0,
  };
}

// GET /api/settings/encryption — which key protects stored credentials, and how much is under it.
router.get('/encryption', fieldLanguage('location'), requireSettingsRead, async (_req, res) => {
  res.json(await encryptionOverview());
});

// POST /api/settings/encryption/rotate — switch to a new key, keeping the old
// one until everything is re-encrypted under the new one.
router.post('/encryption/rotate', fieldLanguage('location'), requireAdmin, async (_req, res) => {
  try {
    const before = await encryptionStatus(true);
    if (before.some((l) => l.unreadable > 0)) {
      return res.status(409).json({ error: 'Some stored values cannot be decrypted with any known key. Resolve that before rotating.' });
    }
    const { keyId: newKeyId } = rotateEncryptionKey();
    const result = await reencryptAll();
    return res.json({ message: `Switched to key ${newKeyId} and re-encrypted ${result.rewritten} stored value(s).`, ...result, ...(await encryptionOverview()) });
  } catch (err) {
    return res.status(400).json({ error: (err as Error).message });
  }
});

// POST /api/settings/encryption/reencrypt — move anything still under an older key forward.
router.post('/encryption/reencrypt', fieldLanguage('location'), requireAdmin, async (_req, res) => {
  const result = await reencryptAll();
  res.json({ message: `Re-encrypted ${result.rewritten} stored value(s).`, ...result, ...(await encryptionOverview()) });
});

// POST /api/settings/encryption/retire — forget older keys once nothing needs them.
router.post('/encryption/retire', fieldLanguage('location'), requireAdmin, async (_req, res) => {
  const overview = await encryptionOverview();
  if (!overview.can_retire) {
    return res.status(409).json({ error: 'Older keys are still needed, or there are none to retire.' });
  }
  const dropped = retireOldEncryptionKeys();
  return res.json({ message: `Retired ${dropped} older key(s).`, ...(await encryptionOverview()) });
});

// DELETE /api/settings/users/:id
router.delete('/users/:id', requireAdmin, async (req, res) => {
  if (parseInt(req.params.id) === req.user!.userId) {
    return res.status(400).json({ error: 'Cannot delete your own account' });
  }
  const result = await query(`DELETE FROM users WHERE id = $1 RETURNING id`, [req.params.id]);
  if (!result.length) return res.status(404).json({ error: 'User not found' });
  // Its sessions stop working on their next request: the account is gone.
  forgetSessionAccount(parseInt(req.params.id, 10));
  return res.json({ message: 'User deleted' });
});

export default router;
