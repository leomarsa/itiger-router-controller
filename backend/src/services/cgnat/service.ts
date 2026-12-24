import { query, queryOne } from '../../config/database';
import { decrypt, encrypt } from '../../utils/crypto';
import { pollerService } from '../pollerRef';
import { createDeviceFromBody } from '../deviceCreation';
import { RouterOSClient } from '../mikrotik/RouterOSClient';
import { usesApiTls } from '../../utils/apiTls';
import { isRestoring } from '../platformBackup/service';
import { tunnel, type TunnelStatus } from './tunnelClient';
import {
  LOGIN, accessTag, adoptionScript, freeAddress, lanRules, newKeyPair, newPassword, newPresharedKey, serviceAccess,
} from './plan';

/**
 * Routers behind CGNAT. Each one opens a WireGuard tunnel to the tunnel
 * container; this gives that container its keys, adds a router as a device once
 * it connects, and opens temporary access to it.
 */

const TICK_MS = 5_000;
/** WireGuard renews a handshake every two minutes while traffic flows. */
export const HANDSHAKE_FRESH_S = 180;

export const TUNNEL_PORT = parseInt(process.env.TUNNEL_PORT || '51820', 10);

export class CgnatError extends Error {
  constructor(message: string, public readonly status = 422) { super(message); }
}

interface ServerRow { private_key_encrypted: string; public_key: string; public_host: string | null }
interface PeerRow {
  id: number; name: string; site_id: number | null; device_id: number | null; address: string; public_key: string;
  preshared_key_encrypted: string; password_encrypted: string; last_error: string | null; endpoint: string | null;
}
export interface AccessRow {
  id: number; device_id: number; service: string; target: string; port: number; client_ip: string; expires_at: string;
}

const SERVICE: Record<string, string> = { winbox: 'winbox', webfig: 'www', ssh: 'ssh' };

class CgnatService {
  private timer: NodeJS.Timeout | null = null;
  private busy = false;
  private started = 0;
  private sent = '';
  private adding = new Set<number>();
  private lastSweep = 0;
  /** Routers being swept; true when another access ended meanwhile. */
  private sweeping = new Map<number, boolean>();
  private error: string | null = 'O túnel ainda não respondeu.';

  /** Why the tunnel container can't be used, or null. */
  get problem(): string | null { return this.error; }

  async start(): Promise<void> {
    const { privateKey, publicKey } = newKeyPair();
    await query(
      `INSERT INTO cgnat_server (id, private_key_encrypted, public_key, public_host) VALUES (1, $1, $2, $3) ON CONFLICT (id) DO NOTHING`,
      [encrypt(privateKey), publicKey, process.env.TUNNEL_PUBLIC_HOST || null]);
    this.timer = setInterval(() => void this.tick(), TICK_MS);
    void this.tick();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  async server(): Promise<ServerRow> {
    const row = await queryOne<ServerRow>(`SELECT * FROM cgnat_server WHERE id = 1`);
    if (!row) throw new CgnatError('O túnel não foi preparado.', 503);
    return row;
  }

  /** Send the keys when the container restarted or the routers changed. */
  private async sync(status: TunnelStatus): Promise<void> {
    const server = await this.server();
    const peers = await query<PeerRow>(`SELECT * FROM cgnat_peers ORDER BY id`);
    const version = JSON.stringify([server.public_key, peers.map((p) => [p.public_key, p.address])]);
    if (status.started === this.started && version === this.sent) return;
    await tunnel.configure({
      private_key: decrypt(server.private_key_encrypted),
      peers: peers.map((p) => ({ public_key: p.public_key, preshared_key: decrypt(p.preshared_key_encrypted), address: p.address, endpoint: p.endpoint ?? '' })),
    });
    this.started = status.started;
    this.sent = version;
  }

  private async tick(): Promise<void> {
    if (this.busy || isRestoring()) return;
    this.busy = true;
    try {
      let status = await tunnel.status();
      await this.sync(status);
      status = await tunnel.status();
      this.error = null;
      await this.recordContact(status);
      await this.closeExpired(status);
    } catch (err) {
      const msg = (err as Error).message;
      if (this.error !== msg) console.warn('[cgnat]', msg);
      this.error = msg;
    } finally {
      this.busy = false;
    }
  }

  private async recordContact(status: TunnelStatus): Promise<void> {
    const live = status.peers.filter((p) => p.handshake > 0);
    if (live.length === 0) return;
    await query(
      `UPDATE cgnat_peers c SET last_handshake = to_timestamp(v.at), endpoint = v.endpoint
         FROM unnest($1::text[], $2::float8[], $3::text[]) AS v(key, at, endpoint)
        WHERE c.public_key = v.key AND c.last_handshake IS DISTINCT FROM to_timestamp(v.at)`,
      [live.map((p) => p.public_key), live.map((p) => p.handshake), live.map((p) => p.endpoint)]);
    const fresh = live.filter((p) => Date.now() / 1000 - p.handshake < HANDSHAKE_FRESH_S).map((p) => p.public_key);
    const waiting = await query<PeerRow>(`SELECT * FROM cgnat_peers WHERE device_id IS NULL AND public_key = ANY($1::text[])`, [fresh]);
    for (const p of waiting) void this.addDevice(p);
  }

  /** The router connected for the first time: it becomes an ordinary device. */
  private async addDevice(p: PeerRow): Promise<void> {
    if (this.adding.has(p.id)) return;
    this.adding.add(p.id);
    try {
      const password = decrypt(p.password_encrypted);
      const r = await createDeviceFromBody({
        name: p.name, ip_address: p.address, api_username: LOGIN, api_password: password, api_port: 8728, api_tls: false,
        ssh_username: LOGIN, ssh_password: password, jump_host_id: null,
      }, pollerService, { requestingUserRole: 'admin', siteId: p.site_id });
      const id = Number(r.body?.['id']);
      if (r.ok && Number.isInteger(id)) {
        await query(`UPDATE cgnat_peers SET device_id = $1, last_error = NULL WHERE id = $2`, [id, p.id]);
        return;
      }
      const dup = r.body?.['existing_device'] as { name?: string } | undefined;
      await this.fail(p.id, dup ? `Este roteador já está no painel como ${dup.name}. Exclua o cadastro antigo para usar o túnel.` : String(r.body?.['error'] ?? 'erro desconhecido'));
    } catch (err) {
      await this.fail(p.id, (err as Error).message);
    } finally {
      // Failed tries wait a little before the next.
      setTimeout(() => this.adding.delete(p.id), 20_000).unref();
    }
  }

  private async fail(id: number, message: string): Promise<void> {
    console.warn(`[cgnat] router ${id} not added: ${message}`);
    await query(`UPDATE cgnat_peers SET last_error = $1 WHERE id = $2`, [message, id]).catch(() => {});
  }

  /** New keys for a router (a new one, or one whose script is made again), and its script. */
  async enroll(o: { id?: number; name?: string; siteId?: number | null }): Promise<{ id: number; script: string }> {
    const server = await this.server();
    if (!server.public_host) throw new CgnatError('Informe primeiro o endereço público deste servidor.');
    const pair = newKeyPair();
    const psk = newPresharedKey();
    const password = newPassword();
    const secrets = [pair.publicKey, encrypt(psk), encrypt(password)];
    let row: { id: number; address: string; device_id: number | null } | null = null;
    if (o.id != null) {
      row = await queryOne(
        `UPDATE cgnat_peers SET public_key = $1, preshared_key_encrypted = $2, password_encrypted = $3, last_error = NULL, last_handshake = NULL, endpoint = NULL
          WHERE id = $4 RETURNING id, address, device_id`, [...secrets, o.id]);
      if (!row) throw new CgnatError('Roteador não encontrado.', 404);
      if (row.device_id != null) {
        await query(`UPDATE devices SET api_password_encrypted = $1, ssh_password_encrypted = $1 WHERE id = $2`, [secrets[2], row.device_id]);
      }
    } else {
      // Two technicians adding at once pick the same address: the loser tries again.
      for (let i = 0; i < 5 && !row; i++) {
        const used = await query<{ address: string }>(`SELECT address FROM cgnat_peers`);
        const address = freeAddress(used.map((u) => u.address));
        if (!address) throw new CgnatError('Não há mais endereços livres no túnel.');
        row = await queryOne(
          `INSERT INTO cgnat_peers (public_key, preshared_key_encrypted, password_encrypted, name, site_id, address)
           VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT (address) DO NOTHING RETURNING id, address, device_id`,
          [...secrets, o.name, o.siteId ?? null, address]);
      }
      if (!row) throw new CgnatError('Não foi possível reservar um endereço. Tente de novo.', 503);
    }
    // The router may connect before the next tick.
    void this.tick();
    return {
      id: row.id,
      script: adoptionScript({
        privateKey: pair.privateKey, presharedKey: psk, serverPublicKey: server.public_key,
        host: server.public_host, port: TUNNEL_PORT, address: row.address, password,
      }),
    };
  }

  private async withDevice<T>(deviceId: number, f: (c: RouterOSClient) => Promise<T>): Promise<T> {
    const d = await queryOne<{ ip_address: string; api_port: number; api_tls: boolean | null; api_username: string; api_password_encrypted: string }>(
      `SELECT ip_address, api_port, api_tls, api_username, api_password_encrypted FROM devices WHERE id = $1`, [deviceId]);
    if (!d) throw new CgnatError('Equipamento não encontrado.', 404);
    const jumpHostId = null; // The tunnel is the route to these.
    const c = new RouterOSClient(d.ip_address, d.api_port, d.api_username, decrypt(d.api_password_encrypted), 10_000, 20_000, usesApiTls(d), jumpHostId);
    try {
      await c.connect();
      return await f(c);
    } finally {
      c.disconnect();
    }
  }

  async openAccess(o: { deviceId: number; userId: number; service: string; lan: { host: string; port: number } | null; web: boolean; clientIp: string; hours: number }): Promise<AccessRow> {
    const peer = await queryOne<{ address: string }>(`SELECT address FROM cgnat_peers WHERE device_id = $1`, [o.deviceId]);
    if (!peer) throw new CgnatError('Este equipamento não usa o túnel.');
    if (this.error) throw new CgnatError(`O túnel não está disponível: ${this.error}`, 503);
    let port = 0;
    if (!o.lan) {
      const name = SERVICE[o.service];
      if (!name) throw new CgnatError('Serviço desconhecido.', 400);
      port = await this.withDevice(o.deviceId, async (c) => {
        const s = serviceAccess(await c.execute('/ip/service/print'), name);
        if (!s.ok) throw new CgnatError(s.error);
        if (s.fix) await c.execute('/ip/service/set', s.fix);
        return s.port;
      });
    }
    const target = o.lan ? `${o.lan.host}:${o.lan.port}` : o.service;
    const expires = Math.floor(Date.now() / 1000) + o.hours * 3600;
    const row = await queryOne<{ id: number }>(
      `INSERT INTO cgnat_access (device_id, user_id, service, target, client_ip, expires_at) VALUES ($1, $2, $3, $4, $5, to_timestamp($6)) RETURNING id`,
      [o.deviceId, o.userId, o.lan ? (o.web ? 'lanweb' : 'lan') : o.service, target, o.clientIp, expires]);
    const id = row!.id;
    try {
      // Port 0 follows the public port, which is what the router's NAT rule matches.
      const f = await tunnel.open({ id, client: o.clientIp, target: `${peer.address}:${port}`, tls: o.service === 'webfig' || o.web, expires });
      if (o.lan) await this.addRules(o.deviceId, id, f.port, o.lan);
      const out = await queryOne<AccessRow>(
        `UPDATE cgnat_access SET port = $1 WHERE id = $2 RETURNING id, device_id, service, target, port, client_ip, expires_at`, [f.port, id]);
      return out!;
    } catch (err) {
      await this.closeAccess(id);
      throw err;
    }
  }

  private async addRules(deviceId: number, id: number, publicPort: number, lan: { host: string; port: number }): Promise<void> {
    await this.withDevice(deviceId, async (c) => {
      for (const r of lanRules(id, publicPort, lan)) {
        const added = await c.execute(`${r.menu}/add`, r.params);
        const ret = added[0]?.['ret'];
        // They must come before whatever is already there.
        if (ret) await c.execute(`${r.menu}/move`, { numbers: ret, destination: '0' }).catch(() => {});
      }
    });
    // On a router with no NAT rule before these, a connection made straight away
    // misses the masquerade and stays stuck (measured on 7.16 and 7.24).
    await new Promise((r) => setTimeout(r, 2_000));
  }

  async closeAccess(id: number): Promise<void> {
    const row = await queryOne<{ device_id: number; service: string }>(
      `UPDATE cgnat_access SET closed_at = NOW() WHERE id = $1 AND closed_at IS NULL RETURNING device_id, service`, [id]);
    await tunnel.close(id).catch(() => {});
    if (row?.service.startsWith('lan')) void this.sweepRules(row.device_id);
  }

  /**
   * Remove the rules of accesses that are over. Also covers ones that ended
   * while the router was unreachable. Until then a leftover rule only answers
   * the manager itself. One sweep at a time per router: closing several at once
   * would have them removing the same rules.
   */
  private async sweepRules(deviceId: number): Promise<void> {
    if (this.sweeping.has(deviceId)) { this.sweeping.set(deviceId, true); return; }
    try {
      do {
        this.sweeping.set(deviceId, false);
        const open = await query<{ id: number }>(`SELECT id FROM cgnat_access WHERE device_id = $1 AND closed_at IS NULL`, [deviceId]);
        const keep = new Set(open.map((o) => accessTag(o.id)));
        await this.withDevice(deviceId, async (c) => {
          for (const menu of ['/ip/firewall/nat', '/ip/firewall/filter']) {
            for (const r of await c.execute(`${menu}/print`)) {
              if ((r['comment'] ?? '').startsWith('iTiger acesso ') && !keep.has(r['comment']!)) await c.execute(`${menu}/remove`, { '.id': r['.id']! });
            }
          }
        });
        await query(`UPDATE cgnat_access SET rules_removed = TRUE WHERE device_id = $1 AND closed_at IS NOT NULL AND NOT id = ANY($2::int[])`, [deviceId, open.map((o) => o.id)]);
      } while (this.sweeping.get(deviceId));
    } catch (err) {
      console.warn(`[cgnat] rules left on device ${deviceId}: ${(err as Error).message}`);
    } finally {
      this.sweeping.delete(deviceId);
    }
  }

  /** An access ends when its time is up, or when the tunnel container lost it by restarting. */
  private async closeExpired(status: TunnelStatus): Promise<void> {
    const live = status.forwards.map((f) => f.id);
    const over = await query<{ id: number }>(
      `SELECT id FROM cgnat_access WHERE closed_at IS NULL AND port IS NOT NULL AND (expires_at <= NOW() OR NOT id = ANY($1::int[]))`, [live]);
    for (const a of over) await this.closeAccess(a.id);
    // Rules left on a router that couldn't be reached when its access ended.
    if (Date.now() - this.lastSweep < 60_000) return;
    this.lastSweep = Date.now();
    const left = await query<{ device_id: number }>(
      `SELECT DISTINCT a.device_id FROM cgnat_access a JOIN cgnat_peers c ON c.device_id = a.device_id
        WHERE a.closed_at IS NOT NULL AND a.service LIKE 'lan%' AND NOT a.rules_removed
          AND c.last_handshake > NOW() - make_interval(secs => ${HANDSHAKE_FRESH_S})`);
    for (const l of left) void this.sweepRules(l.device_id);
  }

  async remove(id: number): Promise<void> {
    await query(`DELETE FROM cgnat_peers WHERE id = $1`, [id]);
    void this.tick();
  }
}

export const cgnatService = new CgnatService();
