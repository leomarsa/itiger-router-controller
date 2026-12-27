/**
 * Everything encrypted with the manager's key, in one place (outside review
 * P2-29).
 *
 * The earlier sweep only re-encrypted device and preset passwords, so SSH
 * private keys, the OIDC client secret and encrypted backups stayed under the
 * old key forever, and the old key could never be retired. It also swallowed
 * every failure, so nothing said when data had become unreadable.
 *
 * This lists every encrypted value, reports which key opens each one, and
 * re-encrypts anything still under an older key.
 */
import { hasPlaintextSecret, sealConfig, sensitiveKeys } from '../utils/alertChannelSecrets';
import { SEALED_PREFIX, isSealed, seal, sealedCiphertext } from '../utils/sealed';
import * as fs from 'fs';
import { query } from '../config/database';
import { encrypt, decrypt, ciphertextKeyState } from '../utils/crypto';

export interface LocationStatus {
  location: string;
  current: number;
  old: number;
  unreadable: number;
}

/** Encrypted columns: table, row key, column, and a name for the UI. */
const COLUMNS: Array<{ table: string; id: string; column: string; label: string }> = [
  { table: 'devices', id: 'id', column: 'api_password_encrypted', label: 'Device API passwords' },
  { table: 'command_secrets', id: 'id', column: 'value_encrypted', label: 'Command secrets' },
  { table: 'platform_backup_destinations', id: 'id', column: 'secret_encrypted', label: 'Platform backup destination secrets' },
  { table: 'platform_backup_settings', id: 'id', column: 'passphrase_encrypted', label: 'Platform backup passphrase' },
  { table: 'device_ca', id: 'id', column: 'key_encrypted', label: 'Certificate authority key' },
  { table: 'devices', id: 'id', column: 'ssh_password_encrypted', label: 'Device SSH passwords' },
  { table: 'credential_presets', id: 'id', column: 'api_password_encrypted', label: 'Credential preset API passwords' },
  { table: 'credential_presets', id: 'id', column: 'ssh_password_encrypted', label: 'Credential preset SSH passwords' },
  { table: 'device_ssh_keys', id: 'device_id', column: 'private_key_encrypted', label: 'Device SSH private keys' },
  { table: 'romon_settings', id: 'id', column: 'secret_encrypted', label: 'RoMON secrets' },
  { table: 'jump_hosts', id: 'id', column: 'password_encrypted', label: 'Jump host passwords' },
  { table: 'jump_hosts', id: 'id', column: 'private_key_encrypted', label: 'Jump host private keys' },
  { table: 'jump_hosts', id: 'id', column: 'passphrase_encrypted', label: 'Jump host key passphrases' },
  // Missed at first: a restore on a new server, or a key change, left it
  // under the old key.
  { table: 'cgnat_server', id: 'id', column: 'private_key_encrypted', label: 'CGNAT tunnel key' },
  { table: 'cgnat_peers', id: 'id', column: 'preshared_key_encrypted', label: 'CGNAT router keys' },
  { table: 'cgnat_peers', id: 'id', column: 'password_encrypted', label: 'CGNAT router passwords' },
  { table: 'firmware_mirrors', id: 'id', column: 'password_encrypted', label: 'Package mirror logins' },
  { table: 'guest_registrations', id: 'id', column: 'data_encrypted', label: 'Guest registrations' },
  { table: 'guest_data_requests', id: 'id', column: 'data_encrypted', label: 'Guest data requests' },
  { table: 'payment_gateways', id: 'id', column: 'credentials_encrypted', label: 'Payment gateway keys' },
];

/** Settings rows that hold one encrypted value: the row's key, the field, and a name for the UI. */
const SETTINGS = [
  { key: 'oidc_config', field: 'client_secret_encrypted', label: 'SSO client secret' },
  { key: 'sms_infobip', field: 'api_key_encrypted', label: 'SMS API key' },
  { key: 'guest_portal_hash', field: 'key_encrypted', label: 'Guest CPF index key' },
] as const;

type Row = { id: number; value: string };

async function columnRows(c: (typeof COLUMNS)[number]): Promise<Row[]> {
  // Identifiers come from the fixed list above, never from a request.
  return query<Row>(`SELECT ${c.id} AS id, ${c.column} AS value FROM ${c.table} WHERE ${c.column} IS NOT NULL AND ${c.column} <> ''`);
}

async function settingSecrets(): Promise<Array<(typeof SETTINGS)[number] & { config: Record<string, unknown>; value: string }>> {
  const rows = await query<{ key: string; value: Record<string, unknown> }>(
    `SELECT key, value FROM app_settings WHERE key = ANY($1)`, [SETTINGS.map((s) => s.key)]);
  return SETTINGS.flatMap((s) => {
    const config = rows.find((r) => r.key === s.key)?.value;
    const value = config && new Map(Object.entries(config)).get(s.field);
    return typeof value === 'string' && value ? [{ ...s, config, value }] : [];
  });
}

/** Alert channels whose settings hold secrets (sealed or not), with their type. */
async function alertChannels(): Promise<Array<{ id: number; type: string; config: Record<string, unknown> }>> {
  return query<{ id: number; type: string; config: Record<string, unknown> }>(`SELECT id, type, config FROM alert_channels`);
}

/** Sealed secret fields of one channel's settings: [key, ciphertext]. */
function sealedFields(type: string, config: Record<string, unknown>): Array<[string, string]> {
  const keys = sensitiveKeys(type);
  const out: Array<[string, string]> = [];
  for (const [key, v] of Object.entries(config ?? {})) {
    const c = keys.has(key) && typeof v === 'string' ? sealedCiphertext(v) : null;
    if (c) out.push([key, c]);
  }
  return out;
}

async function webhookSecrets(): Promise<Array<{ id: number; secret: string }>> {
  return query<{ id: number; secret: string }>(`SELECT id, secret FROM webhooks WHERE secret IS NOT NULL AND secret <> ''`);
}

const TOTP_COLUMNS = ['totp_secret', 'totp_pending_secret'] as const;

/** Two-factor secrets, sealed or (before 2.17.0) not. */
async function totpSecrets(): Promise<Array<{ id: number; column: (typeof TOTP_COLUMNS)[number]; secret: string }>> {
  const rows = await Promise.all(TOTP_COLUMNS.map(async (column) =>
    (await query<{ id: number; secret: string }>(`SELECT id, ${column} AS secret FROM users WHERE ${column} IS NOT NULL AND ${column} <> ''`))
      .map((r) => ({ ...r, column }))));
  return rows.flat();
}

/**
 * Seal alert channel and webhook secrets stored in plaintext before 0.24.50
 * (outside review S7). Run at startup once the key is confirmed; values
 * already sealed are left alone, so it is a no-op after the first run.
 */
export async function sealPlaintextSecrets(): Promise<number> {
  let sealed = 0;
  for (const ch of await alertChannels()) {
    if (!ch.config || !hasPlaintextSecret(ch.type, ch.config)) continue;
    await query(`UPDATE alert_channels SET config = $1 WHERE id = $2`, [JSON.stringify(sealConfig(ch.type, ch.config)), ch.id]);
    sealed++;
  }
  for (const w of await webhookSecrets()) {
    if (isSealed(w.secret)) continue;
    await query(`UPDATE webhooks SET secret = $1 WHERE id = $2`, [seal(w.secret), w.id]);
    sealed++;
  }
  for (const t of await totpSecrets()) {
    if (isSealed(t.secret)) continue;
    // Only if it is still the one read: someone may be setting up a new one.
    await query(`UPDATE users SET ${t.column} = $1 WHERE id = $2 AND ${t.column} = $3`, [seal(t.secret), t.id, t.secret]);
    sealed++;
  }
  if (sealed > 0) console.log(`[secrets] encrypted ${sealed} alert channel, webhook or two-factor secret(s) that were stored in plaintext`);
  return sealed;
}

async function encryptedBackups(): Promise<Array<{ id: number; file_path: string }>> {
  return query<{ id: number; file_path: string }>(`SELECT id, file_path FROM backups WHERE encrypted = TRUE`);
}

function tally(location: string, states: Array<'current' | 'old' | 'none'>): LocationStatus {
  return {
    location,
    current: states.filter((s) => s === 'current').length,
    old: states.filter((s) => s === 'old').length,
    unreadable: states.filter((s) => s === 'none').length,
  };
}

/**
 * Which key opens each stored value, by location. Backups are read from disk,
 * so `includeFiles` can be turned off where that would be slow (startup).
 */
export async function encryptionStatus(includeFiles = true): Promise<LocationStatus[]> {
  const out: LocationStatus[] = [];
  for (const c of COLUMNS) {
    const rows = await columnRows(c);
    out.push(tally(c.label, rows.map((r) => ciphertextKeyState(r.value))));
  }
  for (const s of await settingSecrets()) out.push(tally(s.label, [ciphertextKeyState(s.value)]));
  const channelStates = (await alertChannels()).flatMap((ch) => sealedFields(ch.type, ch.config).map(([, c]) => ciphertextKeyState(c)));
  out.push(tally('Alert channel secrets', channelStates));
  const hookStates = (await webhookSecrets()).map((w) => sealedCiphertext(w.secret)).filter((c): c is string => !!c).map(ciphertextKeyState);
  out.push(tally('Webhook signing secrets', hookStates));
  const totpStates = (await totpSecrets()).map((t) => sealedCiphertext(t.secret)).filter((c): c is string => !!c).map(ciphertextKeyState);
  out.push(tally('Two-factor secrets', totpStates));
  if (includeFiles) {
    const states: Array<'current' | 'old' | 'none'> = [];
    for (const b of await encryptedBackups()) {
      try {
        states.push(ciphertextKeyState(fs.readFileSync(b.file_path, 'utf8').trim()));
      } catch {
        states.push('none'); // missing or unreadable file
      }
    }
    out.push(tally('Encrypted backups', states));
  }
  return out.filter((l) => l.current + l.old + l.unreadable > 0);
}

export interface ReencryptResult {
  rewritten: number;
  unreadable: number;
}

/** Re-encrypt every value still under an older key. Values no key opens are counted, not touched. */
export async function reencryptAll(): Promise<ReencryptResult> {
  let rewritten = 0;
  let unreadable = 0;

  for (const c of COLUMNS) {
    for (const row of await columnRows(c)) {
      const state = ciphertextKeyState(row.value);
      if (state === 'none') { unreadable++; continue; }
      if (state === 'current') continue;
      await query(`UPDATE ${c.table} SET ${c.column} = $1 WHERE ${c.id} = $2`, [encrypt(decrypt(row.value)), row.id]);
      rewritten++;
    }
  }

  for (const s of await settingSecrets()) {
    const state = ciphertextKeyState(s.value);
    if (state === 'none') unreadable++;
    else if (state === 'old') {
      const config = { ...s.config, [s.field]: encrypt(decrypt(s.value)) };
      await query(`UPDATE app_settings SET value = $1, updated_at = NOW() WHERE key = $2`, [config, s.key]);
      rewritten++;
    }
  }

  for (const ch of await alertChannels()) {
    const replaced = new Map<string, string>();
    for (const [key, c] of sealedFields(ch.type, ch.config)) {
      const state = ciphertextKeyState(c);
      if (state === 'none') { unreadable++; continue; }
      if (state === 'current') continue;
      replaced.set(key, SEALED_PREFIX + encrypt(decrypt(c)));
      rewritten++;
    }
    if (replaced.size > 0) {
      const config = Object.fromEntries(Object.entries(ch.config).map(([k, v]) => [k, replaced.get(k) ?? v]));
      await query(`UPDATE alert_channels SET config = $1 WHERE id = $2`, [JSON.stringify(config), ch.id]);
    }
  }

  for (const w of await webhookSecrets()) {
    const c = sealedCiphertext(w.secret);
    if (!c) continue;
    const state = ciphertextKeyState(c);
    if (state === 'none') { unreadable++; continue; }
    if (state === 'current') continue;
    await query(`UPDATE webhooks SET secret = $1 WHERE id = $2`, [SEALED_PREFIX + encrypt(decrypt(c)), w.id]);
    rewritten++;
  }

  for (const t of await totpSecrets()) {
    const c = sealedCiphertext(t.secret);
    if (!c) continue;
    const state = ciphertextKeyState(c);
    if (state === 'none') { unreadable++; continue; }
    if (state === 'current') continue;
    await query(`UPDATE users SET ${t.column} = $1 WHERE id = $2 AND ${t.column} = $3`, [SEALED_PREFIX + encrypt(decrypt(c)), t.id, t.secret]);
    rewritten++;
  }

  for (const b of await encryptedBackups()) {
    let content: string;
    try {
      content = fs.readFileSync(b.file_path, 'utf8').trim();
    } catch {
      unreadable++;
      continue;
    }
    const state = ciphertextKeyState(content);
    if (state === 'none') { unreadable++; continue; }
    if (state === 'current') continue;
    // Write beside the original and rename over it, so a crash never leaves a half-written backup.
    const tmp = `${b.file_path}.reencrypt`;
    fs.writeFileSync(tmp, encrypt(decrypt(content)), { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmp, b.file_path);
    rewritten++;
  }

  if (rewritten > 0) console.log(`[secrets] re-encrypted ${rewritten} stored value(s) under the current key`);
  if (unreadable > 0) console.error(`[secrets] ${unreadable} stored value(s) can't be decrypted with any known key`);
  return { rewritten, unreadable };
}

/** Stored values no known key opens, from the database only (quick enough for startup). */
export async function countUnreadable(): Promise<number> {
  const status = await encryptionStatus(false);
  return status.reduce((n, l) => n + l.unreadable, 0);
}

/** Which table columns hold encrypted values (read-only), for comparing backups (#2 of 2026-10-18). */
export function encryptedColumns(): ReadonlyArray<{ table: string; column: string; label: string }> {
  return COLUMNS.map(({ table, column, label }) => ({ table, column, label }));
}
