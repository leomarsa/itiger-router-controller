import { GUEST_BLOCKED_LIST, GUEST_BLOCKED_NETWORKS, GUEST_PAGE_COMMENT, isIsolated, isolationRuleIds, isolationRules, planIsolation } from '../guestIsolation';

type Ros = Record<string, string>;
const lists = GUEST_BLOCKED_NETWORKS.map((address) => ({ list: GUEST_BLOCKED_LIST, address }));
const made = (server: string, iface: string): Ros[] => isolationRules(server, iface).map((r, i) => ({ ...r, '.id': `*${server}${i}` }));
const PLACEHOLDER: Ros = { '.id': '*1', chain: 'unused-hs-chain', action: 'passthrough', comment: 'place hotspot rules here', disabled: 'true' };
const FAST: Ros = { '.id': '*2', chain: 'forward', action: 'fasttrack-connection' };

/** Would this port be dropped by a "1-52,54-64871" style list? */
const covers = (ports: string, port: number) => ports.split(',').some((p) => {
  const [a, b = a] = p.split('-').map(Number);
  return port >= a! && port <= b!;
});

describe('guest isolation', () => {
  it('only drops, and only on the guest interface', () => {
    for (const r of isolationRules('guest', 'br-guest')) expect(r).toMatchObject({ action: 'drop', 'in-interface': 'br-guest' });
  });
  it('leaves open what a hotspot client needs and nothing else', () => {
    const [, tcp, udp] = isolationRules('guest', 'br-guest');
    for (const p of [53, 64872, 64873, 64874, 64875]) expect(covers(tcp!['dst-port']!, p)).toBe(false);
    for (const p of [21, 22, 23, 80, 443, 8291, 8728, 8729]) expect(covers(tcp!['dst-port']!, p)).toBe(true);
    for (const p of [53, 67, 123, 64872]) expect(covers(udp!['dst-port']!, p)).toBe(false);
    for (const p of [161, 500, 5678, 51820]) expect(covers(udp!['dst-port']!, p)).toBe(true);
  });
  it('goes below the hotspot placeholder and above everything else', () => {
    const plan = planIsolation('guest', 'br-guest', [{ '.id': '*D', dynamic: 'true' }, PLACEHOLDER, FAST], []);
    expect(plan).toMatchObject({ networks: GUEST_BLOCKED_NETWORKS, remove: [], placeBefore: '*2' });
    expect(plan.add).toHaveLength(3);
    expect(planIsolation('guest', 'br-guest', [], []).placeBefore).toBeNull();
    // The way to the guests' own page stays above the drops.
    expect(planIsolation('guest', 'br-guest', [{ '.id': '*P', comment: GUEST_PAGE_COMMENT }, FAST], []).placeBefore).toBe('*2');
  });
  it('changes nothing the second time', () => {
    const rules = [PLACEHOLDER, ...made('guest', 'br-guest'), FAST];
    expect(planIsolation('guest', 'br-guest', rules, lists)).toMatchObject({ networks: [], add: [], remove: [] });
    expect(isIsolated('guest', 'br-guest', rules, lists)).toBe(true);
  });
  it.each<[string, Ros]>([['disabled', { disabled: 'true' }], ['narrowed', { 'src-address': '10.0.0.5' }], ['edited', { action: 'accept' }]])(
    'replaces a rule that was %s', (_n, change) => {
      const rules = made('guest', 'br-guest');
      rules[0] = { ...rules[0]!, ...change };
      expect(isIsolated('guest', 'br-guest', rules, lists)).toBe(false);
      const plan = planIsolation('guest', 'br-guest', rules, lists);
      expect(plan.remove).toEqual([rules[0]!['.id']]);
      expect(plan.add).toHaveLength(1);
    });
  it('follows the hotspot to another interface, and leaves another hotspot alone', () => {
    const rules = [...made('guest', 'br-guest'), ...made('guest-2', 'vlan50')];
    expect(planIsolation('guest', 'vlan60', rules, lists).remove).toEqual(['*guest0', '*guest1', '*guest2']);
    expect(isolationRuleIds('guest', rules)).toEqual(['*guest0', '*guest1', '*guest2']);
  });
});
