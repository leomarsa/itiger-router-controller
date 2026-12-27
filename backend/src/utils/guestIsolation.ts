/**
 * Firewall rules that keep a hotspot's guests on the internet and nothing
 * else: no private network behind the router, and none of the router's own
 * services except what a hotspot client needs (DNS, DHCP, time, the login page).
 *
 * Only drops, matched on the guest interface, so they never open anything or
 * touch other traffic. They go to the top of the table, below RouterOS's
 * hotspot placeholder. A hotspot made before this existed is left as it is
 * until someone turns isolation on.
 */
import { isHotspotPlaceholder } from './zoneFirewall';

type Ros = Record<string, string>;

/** The rule that lets guests open this server's page (guestPortal/routerPages); it stays above the drops. */
export const GUEST_PAGE_COMMENT = 'itiger: página do visitante';
export const GUEST_PAGE_LIST = 'itiger-guest-page';
export const GUEST_BLOCKED_LIST = 'itiger-guest-blocked';
/** Private, carrier-shared, link-local and tunnel (198.18/15) addresses. */
export const GUEST_BLOCKED_NETWORKS = [
  '10.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16', '100.64.0.0/10', '169.254.0.0/16', '198.18.0.0/15',
];

const yes = (v: string | undefined) => v === 'true' || v === 'yes';
const tag = (server: string) => `itiger-guest:${server} `;

/** The rules, in order. Everything but DNS (53) and the hotspot's own ports (64872-64875). */
export function isolationRules(server: string, iface: string): Ros[] {
  return [
    {
      chain: 'forward', action: 'drop', 'in-interface': iface, 'connection-state': 'new',
      'dst-address-list': GUEST_BLOCKED_LIST, comment: `${tag(server)}no access to private networks`,
    },
    {
      chain: 'input', action: 'drop', 'in-interface': iface, protocol: 'tcp',
      'dst-port': '1-52,54-64871,64876-65535', comment: `${tag(server)}no access to the router (TCP)`,
    },
    {
      // Also open: DHCP (67) and the time (123).
      chain: 'input', action: 'drop', 'in-interface': iface, protocol: 'udp',
      'dst-port': '1-52,54-66,68-122,124-64871,64873-65535', comment: `${tag(server)}no access to the router (UDP)`,
    },
  ];
}

const FIELDS = ['chain', 'action', 'in-interface', 'connection-state', 'dst-address-list', 'protocol', 'dst-port'];
const same = (a: Ros, b: Ros) => FIELDS.every((f) => (a[f] ?? '') === (b[f] ?? ''));
/** Fields that would make a rule match less than it should. */
const NARROWING = ['src-address', 'src-address-list', 'dst-address', 'src-mac-address', 'in-interface-list', 'out-interface', 'out-interface-list', 'src-port', 'time', 'limit', 'layer7-protocol', 'content'];
const working = (r: Ros) => !yes(r.disabled) && !yes(r.invalid) && NARROWING.every((f) => !r[f]);

const ours = (rules: Ros[], server: string) => rules.filter((r) => !yes(r.dynamic) && (r.comment ?? '').startsWith(tag(server)));
const missingNetworks = (lists: Ros[]) => GUEST_BLOCKED_NETWORKS.filter((n) =>
  !lists.some((e) => e.list === GUEST_BLOCKED_LIST && e.address === n && !yes(e.disabled)));

export interface IsolationPlan {
  networks: string[];
  add: Ros[];
  /** Ours, but for another interface, changed by hand or disabled. */
  remove: string[];
  placeBefore: string | null;
}

export function planIsolation(server: string, iface: string, rules: Ros[], lists: Ros[]): IsolationPlan {
  const wanted = isolationRules(server, iface);
  const mine = ours(rules, server);
  const kept = wanted.map((w) => mine.find((r) => working(r) && same(r, w)));
  const anchor = rules.find((r) => !yes(r.dynamic) && r['.id'] && !isHotspotPlaceholder(r) && !mine.includes(r) && r.comment !== GUEST_PAGE_COMMENT);
  return {
    networks: missingNetworks(lists),
    add: wanted.filter((_, i) => !kept[i]),
    remove: mine.filter((r) => !kept.includes(r)).map((r) => r['.id']),
    placeBefore: anchor?.['.id'] ?? null,
  };
}

/** Are this hotspot's guests kept off the private networks and the router right now? */
export function isIsolated(server: string, iface: string, rules: Ros[], lists: Ros[]): boolean {
  const p = planIsolation(server, iface, rules, lists);
  return p.networks.length === 0 && p.add.length === 0;
}

export const isolationRuleIds = (server: string, rules: Ros[]): string[] => ours(rules, server).map((r) => r['.id']);
