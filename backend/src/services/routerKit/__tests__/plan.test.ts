import { BRIDGE, dnsRules, guestPool, isNeighbour, kitFor, planKit, type Inventory } from '../plan';

type Ros = Record<string, string>;
const ether = (n: number, extra: Ros = {}): Ros => ({ name: `ether${n}`, type: 'ether', running: 'false', ...extra });
const blank = (change: Partial<Inventory> = {}): Inventory => ({
  board: 'RB4011iGS+', version: '7.16.2 (stable)',
  interfaces: [ether(1, { running: 'true' }), ...[2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => ether(n)), { name: 'sfp-sfpplus1', type: 'ether' }],
  bridges: [], bridgePorts: [], addresses: [{ address: '192.168.10.30/24', interface: 'ether1', dynamic: 'true' }],
  routes: [{ 'dst-address': '0.0.0.0/0', gateway: '192.168.10.1', 'immediate-gw': '192.168.10.1%ether1', active: 'true' }],
  dhcpClients: [{ interface: 'ether1' }], dhcpServers: [], hotspots: [], filter: [], dns: { 'allow-remote-requests': 'false' }, deviceMode: {},
  server: '192.168.10.5', managed: '192.168.10.30', ...change,
});
const codes = (i: Inventory, o = {}) => planKit(i, o).problems.map((p) => p.code);
const step = (i: Inventory, code: string) => planKit(i).steps.find((s) => s.code === code);

describe('automatic router configuration', () => {
  it('knows the two kits', () => {
    expect([kitFor('RB4011iGS+5HacQ2HnD'), kitFor('RB760iGS'), kitFor('hEX S'), kitFor('RB5009UG+S+')]).toEqual(['rb4011', 'hex', 'hex', 'other']);
  });

  it('uses the standard ports and leaves the internet port alone', () => {
    const p = planKit(blank());
    expect(p.options).toEqual({ kit: 'rb4011', ports: ['ether4', 'ether5'], gateway: '10.50.0.1/22', rate: '10M/10M' });
    expect(p.ports.map((x) => x.name)).not.toContain('ether1');
    expect(p.internet).toBe('ether1');
    expect(p.steps.map((s) => s.code)).toEqual(['internet', 'bridge', 'dns', 'hotspot', 'masquerade', 'isolation']);
    expect(planKit(blank({ board: 'RB760iGS' })).options.gateway).toBe('10.50.0.1/24');
    expect(guestPool('10.50.0.1/22')).toEqual({ range: '10.50.0.10-10.50.3.254', size: 1013 });
  });

  it('uses the bridge and address that are already there', () => {
    const i = blank({
      bridges: [{ name: BRIDGE }], bridgePorts: [{ interface: 'ether6', bridge: BRIDGE }],
      addresses: [...blank().addresses, { address: '172.20.5.1/24', interface: BRIDGE }],
    });
    expect(planKit(i).options).toMatchObject({ ports: ['ether6'], gateway: '172.20.5.1/24' });
    expect(planKit(i).problems).toEqual([]);
    expect(codes(blank({ dhcpServers: [{ name: 'dhcp1', interface: BRIDGE }] }))).toEqual(['dhcp']);
  });

  it('takes ports out of the factory bridge, unless the panel arrives through it', () => {
    const bridgePorts = [2, 3, 4, 5].map((n) => ({ interface: `ether${n}`, bridge: 'bridge' }));
    const bridges = [{ name: 'bridge' }];
    expect(step(blank({ bridges, bridgePorts }), 'bridge')).toMatchObject({ moved: [{ port: 'ether4', from: 'bridge' }, { port: 'ether5', from: 'bridge' }] });
    const through = blank({ bridges, bridgePorts, addresses: [{ address: '192.168.10.30/24', interface: 'bridge' }], routes: [], dhcpClients: [] });
    expect(planKit(through).ports.map((p) => p.name)).not.toContain('ether4');
  });

  it('stops before touching a router it should not', () => {
    expect(codes(blank({ version: '6.49.10 (long-term)' }))).toEqual(['version']);
    expect(codes(blank({ version: '7.8 (stable)' }))).toEqual(['version']);
    expect(codes(blank({ hotspots: [{ name: 'hs1' }] }))).toEqual(['hotspot']);
    expect(codes(blank({ deviceMode: { mode: 'home', hotspot: 'no' } }))).toEqual(['device_mode']);
    expect(codes(blank({ interfaces: [ether(1)] }))).toEqual(['no_ports']);
    expect(codes(blank(), { ports: [] })).toEqual(['choose_port']);
    expect(codes(blank(), { ports: ['ether1'] })).toEqual(['bad_port']);
    expect(codes(blank({ addresses: [], routes: [] }))).toEqual(['unreachable']);
    expect(planKit(blank({ hotspots: [{ name: 'hs1' }] })).steps).toEqual([]);
  });

  it.each(['10.50.0.1', '8.8.8.1/24', '10.50.0.9/24', '10.50.0.1/8', '10.50.0.1/30', 'x', ''])('refuses %p as the guest network', (gateway) => {
    expect(codes(blank(), { gateway })).toEqual(['bad_network']);
  });

  it('keeps the guest network apart from the ones in use', () => {
    expect(codes(blank(), { gateway: '192.168.10.1/24' })).toEqual(['overlap']);
    expect(codes(blank({ server: '10.50.0.77' }), { gateway: '10.50.0.1/24' })).toEqual(['overlap']);
    const busy = blank({ addresses: [{ address: '10.50.1.2/24', interface: 'ether1' }], managed: '10.50.1.2' });
    expect(planKit(busy).options.gateway).toBe('10.60.0.1/22');
    expect(codes(blank(), { rate: '10M' })).toEqual(['bad_rate']);
    expect(codes(blank(), { rate: '' })).toEqual([]);
  });

  it('says so when the router has no internet, and changes nothing there', () => {
    expect(planKit(blank({ routes: [], dhcpClients: [] })).steps[0]).toEqual({ code: 'internet', port: 'ether1', online: false });
  });

  it('puts guests ahead of FastTrack, which would skip their speed limit', () => {
    const filter = [{ '.id': '*1', chain: 'forward', action: 'fasttrack-connection' }];
    expect(step(blank({ filter }), 'fasttrack')).toEqual({ code: 'fasttrack', before: '*1' });
  });

  it('plans the same wherever the router is', () => {
    const elsewhere = blank({
      addresses: [{ address: '198.51.100.7/24', interface: 'ether3' }], managed: '198.18.0.9', server: '198.18.0.1', dhcpClients: [],
      routes: [{ 'dst-address': '0.0.0.0/0', gateway: '198.51.100.1', 'immediate-gw': '198.51.100.1%ether3', active: 'true' }],
    });
    expect(planKit(elsewhere).options).toEqual(planKit(blank()).options);
    expect(planKit(elsewhere).steps.slice(1)).toEqual(planKit(blank()).steps.slice(1));
    for (const r of dnsRules()) expect(r).toMatchObject({ action: 'drop', 'in-interface': `!${BRIDGE}`, 'dst-port': '53' });
  });

  it('knows when the server is on the same network', () => {
    const at = [{ address: '192.168.10.30/24' }, { address: '10.9.0.2/32' }];
    expect(isNeighbour('192.168.10.5', at)).toBe(true);
    for (const ip of ['192.168.11.5', '198.18.0.1', '10.9.0.2', '']) expect(isNeighbour(ip, at)).toBe(false);
  });
});
