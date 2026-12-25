import * as crypto from 'crypto';
import { isIPv4 } from 'net';

/**
 * Routers behind CGNAT: keys, addresses, the adoption script and the rules for
 * reaching a device behind one. No I/O, so all of it can be tested.
 */

/** The manager's address inside the tunnel. Must match tunnel/main.go. */
export const SERVER_ADDRESS = '198.18.0.1';
export const TUNNEL_MTU = 1280;
export const INTERFACE = 'itiger';
export const LOGIN = 'itiger';

const PREFIX_START = 0xc6120000; // 198.18.0.0
const PREFIX_END = 0xc613ffff; //   198.19.255.255

const b64 = (b: Buffer) => b.toString('base64');

/** A WireGuard key pair, as base64. */
export function newKeyPair(): { privateKey: string; publicKey: string } {
  const pair = crypto.generateKeyPairSync('x25519');
  const jwk = pair.privateKey.export({ format: 'jwk' }) as { d: string; x: string };
  return { privateKey: b64(Buffer.from(jwk.d, 'base64url')), publicKey: b64(Buffer.from(jwk.x, 'base64url')) };
}

export const newPresharedKey = (): string => b64(crypto.randomBytes(32));
export const newPassword = (): string => crypto.randomBytes(24).toString('base64url');

export function ipToInt(ip: string): number {
  return ip.split('.').reduce((n, p) => n * 256 + Number(p), 0);
}
const intToIp = (n: number) => [24, 16, 8, 0].map((s) => Math.floor(n / 2 ** s) % 256).join('.');

/** The lowest tunnel address not in use, or null when all are. */
export function freeAddress(used: Iterable<string>): string | null {
  const taken = new Set(used);
  taken.add(SERVER_ADDRESS);
  for (let n = PREFIX_START + 1; n < PREFIX_END; n++) {
    const ip = intToIp(n);
    if (!taken.has(ip)) return ip;
  }
  return null;
}

export const isTunnelAddress = (ip: string): boolean =>
  isIPv4(ip) && ipToInt(ip) >= PREFIX_START && ipToInt(ip) <= PREFIX_END;

/** A RouterOS string literal. */
export function quote(s: string): string {
  return `"${s.replace(/[\\"$?]/g, '\\$&').replace(/\r/g, '').replace(/\n/g, '\\n')}"`;
}

/** The host name or IPv4 address routers connect to; null when it isn't one. */
export function parsePublicHost(v: unknown): string | null {
  const s = typeof v === 'string' ? v.trim().toLowerCase() : '';
  if (isIPv4(s)) return s;
  return s.length <= 253 && /^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(s) ? s : null;
}

export interface ScriptInput {
  privateKey: string;
  presharedKey: string;
  serverPublicKey: string;
  host: string;
  port: number;
  address: string;
  password: string;
}

/**
 * What the technician pastes into the router's terminal (RouterOS 7). It can be
 * pasted again: everything it made before is removed first. The private key is
 * only ever here; the manager keeps the public one.
 */
export function adoptionScript(i: ScriptInput): string {
  const srv = SERVER_ADDRESS;
  return `{
:put "iTiger: configurando..."
/ip firewall filter remove [find comment="iTiger"]
/ip firewall nat remove [find comment~"^iTiger acesso"]
/ip address remove [find comment="iTiger"]
/interface wireguard peers remove [find comment="iTiger"]
/interface wireguard remove [find name="${INTERFACE}"]
/user remove [find name="${LOGIN}"]
/user group remove [find name="${LOGIN}"]
/interface wireguard add name="${INTERFACE}" mtu=${TUNNEL_MTU} private-key=${quote(i.privateKey)} comment="iTiger"
/interface wireguard peers add interface="${INTERFACE}" public-key=${quote(i.serverPublicKey)} preshared-key=${quote(i.presharedKey)} endpoint-address=${quote(i.host)} endpoint-port=${i.port} allowed-address=${srv}/32 persistent-keepalive=25s comment="iTiger"
/ip address add address=${i.address}/32 network=${srv} interface="${INTERFACE}" comment="iTiger"
/user group add name="${LOGIN}" policy=local,ssh,ftp,reboot,read,write,policy,test,password,sniff,sensitive,api,romon
/user add name="${LOGIN}" group="${LOGIN}" password=${quote(i.password)} address=${srv}/32 comment="iTiger"
:local r [/ip firewall filter add chain=input in-interface="${INTERFACE}" src-address=${srv} action=accept comment="iTiger"]
:do { /ip firewall filter move $r destination=0 } on-error={}
:foreach s in={"api";"ssh"} do={
  :foreach i in=[/ip service find name=$s] do={
    :local d false
    :do { :set d [/ip service get $i dynamic] } on-error={}
    :if ($d != true) do={
      :local a ""
      :do { :set a [/ip service get $i address] } on-error={}
      :if ([:len $a] = 0) do={ :do { :set a [/ip service get $i available-from] } on-error={} }
      :if ([/ip service get $i disabled]) do={
        /ip service set $i address=${srv}/32 disabled=no
      } else={
        :if ([:len $a] > 0) do={ /ip service set $i address=($a,${srv}/32) }
      }
    }
  }
}
:put "iTiger: pronto. O roteador aparece no painel em alguns segundos."
}
`;
}

/** The script with what it tells the technician in English. */
export const englishScript = (script: string) => script
  .replace(':put "iTiger: configurando..."', ':put "iTiger: setting up..."')
  .replace(':put "iTiger: pronto. O roteador aparece no painel em alguns segundos."', ':put "iTiger: done. The router shows in the panel in a few seconds."');

/** Undoes adoptionScript on the router. */
export const REMOVE_SCRIPT = `{
/ip firewall filter remove [find comment~"^iTiger"]
/ip firewall nat remove [find comment~"^iTiger acesso"]
/ip address remove [find comment="iTiger"]
/interface wireguard peers remove [find comment="iTiger"]
/interface wireguard remove [find name="${INTERFACE}"]
/user remove [find name="${LOGIN}"]
/user group remove [find name="${LOGIN}"]
}
`;

/**
 * A device behind the router, as asked for: IPv4 on a private network. Public
 * addresses are refused, so a customer's router can't be used as a way out to
 * the internet.
 */
export function parseLanTarget(host: unknown, port: unknown): { host: string; port: number } | null {
  const h = typeof host === 'string' ? host.trim() : '';
  const p = Number(port);
  if (!isIPv4(h) || !Number.isInteger(p) || p < 1 || p > 65535) return null;
  const n = ipToInt(h);
  const inNet = (net: string, bits: number) => Math.floor(n / 2 ** (32 - bits)) === Math.floor(ipToInt(net) / 2 ** (32 - bits));
  if (![['10.0.0.0', 8], ['172.16.0.0', 12], ['192.168.0.0', 16], ['100.64.0.0', 10]].some(([a, b]) => inNet(a as string, b as number))) return null;
  return { host: intToIp(n), port: p };
}

export const accessTag = (id: number): string => `iTiger acesso ${id}`;

export interface RuleAdd {
  menu: '/ip/firewall/nat' | '/ip/firewall/filter';
  params: Record<string, string>;
}

/**
 * Rules that lead from the tunnel to a device behind the router. The masquerade
 * brings the reply back even when the device uses another gateway.
 */
export function lanRules(id: number, publicPort: number, t: { host: string; port: number }): RuleAdd[] {
  const common = { 'src-address': SERVER_ADDRESS, protocol: 'tcp', comment: accessTag(id) };
  const toDevice = { 'dst-address': t.host, 'dst-port': String(t.port) };
  return [
    { menu: '/ip/firewall/nat', params: { ...common, chain: 'dstnat', 'in-interface': INTERFACE, 'dst-port': String(publicPort), action: 'dst-nat', 'to-addresses': t.host, 'to-ports': String(t.port) } },
    { menu: '/ip/firewall/nat', params: { ...common, ...toDevice, chain: 'srcnat', action: 'masquerade' } },
    { menu: '/ip/firewall/filter', params: { ...common, ...toDevice, chain: 'forward', 'in-interface': INTERFACE, action: 'accept' } },
  ];
}

type Row = Record<string, string>;
const yes = (v: string | undefined) => v === 'true' || v === 'yes';

/**
 * Whether a RouterOS service can be used from the tunnel. `fix` is what to set
 * when it only answers other addresses; one the owner turned off stays off.
 */
export function serviceAccess(rows: Row[], name: string):
  { ok: true; port: number; fix?: Record<string, string> } | { ok: false; error: string } {
  // RouterOS 7.2x also lists each open connection as a dynamic row.
  const s = rows.find((r) => r['name'] === name && !yes(r['dynamic']));
  if (!s) return { ok: false, error: `O roteador não tem o serviço ${name}.` };
  if (yes(s['disabled'])) {
    return { ok: false, error: `O serviço ${name} está desligado neste roteador. Para ligar: /ip service enable ${name}` };
  }
  // Renamed in newer versions.
  const field = 'available-from' in s ? 'available-from' : 'address';
  const from = s[field] ?? '';
  const port = parseInt(s['port'] ?? '', 10);
  if (from === '' || from.split(',').some((a) => a.split('/')[0] === SERVER_ADDRESS)) return { ok: true, port };
  return { ok: true, port, fix: { '.id': s['.id'] ?? '', [field]: `${from},${SERVER_ADDRESS}/32` } };
}
