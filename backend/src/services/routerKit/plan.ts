import { isIPv4 } from 'net';

/**
 * Everything a router with no configuration needs to become a hotspot: what
 * was found on it, what will be done, and why it can't be when it can't.
 * No I/O, so every decision is tested without a router.
 *
 * The person only registers the router, already online. Nothing here depends
 * on, or changes, the port, address or network it gets its internet from, so a
 * configured router keeps working when it is moved to another place.
 */
type Ros = Record<string, string>;

export type KitId = 'hex' | 'rb4011' | 'other';
/** Bits of the guest network, and how many guests the model's license lets in at once. */
export const KITS: Record<KitId, { bits: number; guests: number | null }> = {
  hex: { bits: 24, guests: 200 },
  rb4011: { bits: 22, guests: 500 },
  other: { bits: 24, guests: null },
};

export const HOTSPOT = 'visitantes';
export const BRIDGE = 'bridge-Hotspot';
/** The standard: both kits have these. */
export const GUEST_PORTS = ['ether4', 'ether5'];
/** Goes on everything this makes that isn't the hotspot's own. */
export const TAG = 'iTiger RB: ';

export interface KitOptions {
  kit: KitId;
  /** Ports the access points are plugged into. */
  ports: string[];
  /** The router's address in the guest network, 10.50.0.1/22. */
  gateway: string;
  /** Per guest, upload/download; '' for no limit. */
  rate: string;
}

export interface Inventory {
  board: string; version: string;
  interfaces: Ros[]; bridges: Ros[]; bridgePorts: Ros[]; addresses: Ros[]; routes: Ros[]; dhcpClients: Ros[];
  dhcpServers: Ros[]; hotspots: Ros[]; filter: Ros[]; dns: Ros;
  /** What the hardware lets the software do; empty before RouterOS 7.13. */
  deviceMode: Ros;
  /** Where this server's connections come from, as the router sees it. */
  server: string | null;
  /** The address the panel reaches the router at. */
  managed: string;
}

export type Problem =
  | { code: 'version'; version: string }
  | { code: 'hotspot'; name: string }
  | { code: 'device_mode' }
  | { code: 'unreachable' }
  | { code: 'dhcp'; name: string }
  | { code: 'no_ports' }
  | { code: 'choose_port' }
  | { code: 'bad_port'; port: string }
  | { code: 'bad_network' }
  | { code: 'overlap'; network: string }
  | { code: 'bad_rate' };

export type Step =
  | { code: 'internet'; port: string; online: boolean }
  /** Answering DNS to guests, and to nobody else. */
  | { code: 'dns' }
  | { code: 'bridge'; ports: string[]; moved: { port: string; from: string }[] }
  | { code: 'hotspot'; gateway: string; pool: string; guests: number; rate: string }
  | { code: 'masquerade' }
  | { code: 'isolation' }
  /** FastTrack skips the guests' speed limits unless their traffic is accepted before it. */
  | { code: 'fasttrack'; before: string };

export interface KitPlan {
  options: KitOptions;
  model: string; version: string;
  /** Ports that can be given to guests, whether something is plugged in, and the bridge each would leave. */
  ports: { name: string; running: boolean; bridge: string | null }[];
  /** The port with the internet, which stays as it is. */
  internet: string | null;
  problems: Problem[];
  steps: Step[];
}

const yes = (v: string | undefined) => v === 'true' || v === 'yes';
const live = (r: Ros) => !yes(r.disabled) && !yes(r.invalid);

// ─── Addresses ───────────────────────────────────────────────────────────────

const toInt = (ip: string) => ip.split('.').reduce((n, p) => n * 256 + Number(p), 0);
const toIp = (n: number) => [24, 16, 8, 0].map((s) => Math.floor(n / 2 ** s) % 256).join('.');

interface Net { first: number; last: number; bits: number; ip: number }
export function parseCidr(raw: string): Net | null {
  const [ip = '', len = '32', ...rest] = raw.split('/');
  const bits = Number(len);
  if (rest.length > 0 || !isIPv4(ip) || !/^\d{1,2}$/.test(len) || bits > 32) return null;
  const size = 2 ** (32 - bits);
  const first = Math.floor(toInt(ip) / size) * size;
  return { first, last: first + size - 1, bits, ip: toInt(ip) };
}
export const networkOf = (cidr: string): string => {
  const n = parseCidr(cidr)!;
  return `${toIp(n.first)}/${n.bits}`;
};
const inside = (n: Net, ip: number) => ip >= n.first && ip <= n.last;
const overlaps = (a: Net, b: Net) => a.first <= b.last && b.first <= a.last;

const PRIVATE = ['10.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16'].map((n) => parseCidr(n)!);
export const isPrivate = (ip: string): boolean => isIPv4(ip) && PRIVATE.some((n) => inside(n, toInt(ip)));

/** The addresses handed to guests; the first ones stay free for access points. */
export function guestPool(gateway: string): { range: string; size: number } {
  const n = parseCidr(gateway)!;
  const from = n.first + 10;
  return { range: `${toIp(from)}-${toIp(n.last - 1)}`, size: n.last - from };
}

/** A private address on a network this router is plugged into. */
export const isNeighbour = (ip: string, addresses: Ros[]): boolean => isPrivate(ip)
  && addresses.some((a) => { const n = parseCidr(a.address ?? ''); return !!n && live(a) && n.bits < 31 && inside(n, toInt(ip)); });

// ─── What was found ──────────────────────────────────────────────────────────

export function kitFor(board: string): KitId {
  if (/4011/.test(board)) return 'rb4011';
  return /760|hEX S/i.test(board) ? 'hex' : 'other';
}

const atLeast = (version: string, major: number, minor: number): boolean => {
  const m = /^(\d+)\.(\d+)/.exec(version);
  return !!m && (Number(m[1]) > major || (Number(m[1]) === major && Number(m[2]) >= minor));
};

/** The interface the panel's connection arrives on. */
export function managementInterface(inv: Inventory): string | null {
  return inv.addresses.find((a) => live(a) && a.address?.split('/')[0] === inv.managed)?.interface ?? null;
}

/** The interface of the active default route, on any RouterOS 7. */
export function internetInterface(inv: Inventory): string | null {
  const route = inv.routes.find((r) => r['dst-address'] === '0.0.0.0/0' && yes(r.active) && !yes(r.disabled));
  if (!route) return null;
  const via = route['immediate-gw'] || route.gateway || '';
  const named = via.includes('%') ? via.split('%')[1]! : via;
  if (inv.interfaces.some((i) => i.name === named)) return named;
  if (!isIPv4(via)) return null;
  return inv.addresses.find((a) => live(a) && inside(parseCidr(a.address!)!, toInt(via)))?.interface ?? null;
}

/**
 * Ethernet and SFP ports that can be given to guests. A port in a bridge counts
 * too: a plain reset puts every port but the first in one. Not when the panel
 * arrives through that bridge, though: it could be the very port in use.
 */
function freePorts(inv: Inventory, taken: (string | null)[]): KitPlan['ports'] {
  return inv.interfaces
    .filter((i) => i.type === 'ether' && !yes(i.disabled) && !taken.includes(i.name!))
    .filter((i) => !inv.addresses.some((a) => a.interface === i.name && !yes(a.disabled)))
    .filter((i) => !inv.dhcpClients.some((d) => d.interface === i.name && !yes(d.disabled)))
    .map((i) => {
      const bridge = inv.bridgePorts.find((p) => p.interface === i.name)?.bridge ?? null;
      return { name: i.name!, running: yes(i.running), bridge: bridge === BRIDGE ? null : bridge };
    })
    .filter((p) => p.bridge === null || !taken.includes(p.bridge));
}

/** What is already in the guests' bridge, else the standard ports, else the last one. */
function suggestPorts(inv: Inventory, ports: KitPlan['ports']): string[] {
  const names = ports.map((p) => p.name);
  const inBridge = names.filter((n) => inv.bridgePorts.some((p) => p.interface === n && p.bridge === BRIDGE));
  if (inBridge.length > 0) return inBridge;
  const standard = GUEST_PORTS.filter((p) => names.includes(p));
  return standard.length > 0 ? standard : names.slice(-1);
}

function freeGateway(inv: Inventory, bits: number): string {
  const used = inv.addresses.map((a) => parseCidr(a.address ?? '')).filter((n): n is Net => n !== null);
  // The bridge may have been made by hand, address and all.
  const own = inv.addresses.find((a) => a.interface === BRIDGE && live(a) && isPrivate(a.address?.split('/')[0] ?? ''));
  if (own) return own.address!;
  const all = ['10.50.0.1', '10.60.0.1', '172.20.0.1', '172.28.0.1', '192.168.100.1'].map((ip) => `${ip}/${bits}`);
  return all.find((g) => !used.some((n) => overlaps(n, parseCidr(g)!))) ?? all[0]!;
}

export function planKit(inv: Inventory, given: Partial<KitOptions> = {}): KitPlan {
  const management = managementInterface(inv);
  const internet = internetInterface(inv);
  const ports = freePorts(inv, [management, internet]);
  const kit = given.kit ?? kitFor(inv.board);
  const options: KitOptions = {
    kit,
    ports: given.ports ?? suggestPorts(inv, ports),
    gateway: given.gateway ?? freeGateway(inv, KITS[kit].bits),
    rate: given.rate ?? '10M/10M',
  };

  const problems: Problem[] = [];
  if (!atLeast(inv.version, 7, 9)) problems.push({ code: 'version', version: inv.version });
  const hotspot = inv.hotspots[0];
  if (hotspot) problems.push({ code: 'hotspot', name: hotspot.name ?? '' });
  if (inv.deviceMode.hotspot === 'no' || inv.deviceMode.hotspot === 'false') problems.push({ code: 'device_mode' });
  if (!management && !internet) problems.push({ code: 'unreachable' });
  const dhcp = inv.dhcpServers.find((d) => d.interface === BRIDGE && d.name !== `${HOTSPOT}-dhcp`);
  if (dhcp) problems.push({ code: 'dhcp', name: dhcp.name ?? '' });
  if (ports.length === 0) problems.push({ code: 'no_ports' });
  else if (options.ports.length === 0) problems.push({ code: 'choose_port' });
  for (const p of options.ports) if (!ports.some((f) => f.name === p)) problems.push({ code: 'bad_port', port: p });
  const net = parseCidr(options.gateway);
  if (!net || net.bits < 16 || net.bits > 27 || !isPrivate(toIp(net.ip)) || net.ip !== net.first + 1) problems.push({ code: 'bad_network' });
  else {
    const clash = inv.addresses.filter((a) => !yes(a.disabled) && a.interface !== BRIDGE).map((a) => a.address!)
      .find((a) => { const n = parseCidr(a); return n && overlaps(n, net); });
    if (clash) problems.push({ code: 'overlap', network: networkOf(clash) });
    else if (inv.server && inside(net, toInt(inv.server))) problems.push({ code: 'overlap', network: inv.server });
  }
  if (!/^(\d+[kMG]?\/\d+[kMG]?)?$/.test(options.rate)) problems.push({ code: 'bad_rate' });

  const steps: Step[] = [];
  if (problems.length === 0) {
    const pool = guestPool(options.gateway);
    steps.push({ code: 'internet', port: internet ?? management!, online: internet !== null });
    steps.push(
      { code: 'bridge', ports: options.ports, moved: ports.flatMap((p) => (p.bridge && options.ports.includes(p.name) ? [{ port: p.name, from: p.bridge }] : [])) },
      // After the bridge, which its rules name.
      ...(yes(inv.dns['allow-remote-requests']) ? [] : [{ code: 'dns' } as const]),
      { code: 'hotspot', gateway: options.gateway, pool: pool.range, guests: pool.size, rate: options.rate },
      { code: 'masquerade' },
      { code: 'isolation' });
    const fast = inv.filter.find((x) => x.chain === 'forward' && x.action === 'fasttrack-connection' && live(x) && !yes(x.dynamic));
    if (fast) steps.push({ code: 'fasttrack', before: fast['.id']! });
  }
  return { options, model: inv.board, version: inv.version, ports, internet: internet ?? management, problems, steps };
}

/** Only guests may ask: an open DNS server on the internet is used to attack others. */
export const dnsRules = (): Ros[] => ['udp', 'tcp'].map((protocol) => ({
  chain: 'input', action: 'drop', protocol, 'dst-port': '53', 'in-interface': `!${BRIDGE}`, comment: `${TAG}DNS dos visitantes`,
}));

/** Guests' open connections, accepted before FastTrack sees them. */
export const guestsBeforeFastTrack = (): Ros[] => ['in-interface', 'out-interface'].map((side) => ({
  chain: 'forward', action: 'accept', 'connection-state': 'established,related', [side]: BRIDGE, comment: `${TAG}limite de velocidade dos visitantes`,
}));
