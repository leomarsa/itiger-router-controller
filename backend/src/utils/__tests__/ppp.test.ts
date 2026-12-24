import { countersFrom, isConcentrator, massDrop, planSessions, sampleFrom, serversFrom, usersFrom, type OpenSession } from '../ppp';

const NOW = new Date('2026-12-24T18:00:00Z');
const ago = (sec: number) => new Date(NOW.getTime() - sec * 1000);
const active = (over: Record<string, string> = {}) => ({
  '.id': '*80000001', name: 'joao', service: 'l2tp', 'caller-id': '203.0.113.7', address: '10.9.0.2', uptime: '1h', 'session-id': '0x81000001', radius: 'false', ...over,
});
const iface = (name: string, rx: number, tx: number) => ({ name, 'rx-byte': String(rx), 'tx-byte': String(tx) });
const plan = (rows: Record<string, string>[], open: OpenSession[] = [], ifaces: Record<string, string>[] = [], bound = new Map<string, string>()) =>
  planSessions({ active: rows, open, counters: countersFrom(ifaces), bound, now: NOW });
/** What is stored after a session was first seen `sec` seconds ago. */
const stored = (over: Partial<OpenSession> = {}): OpenSession => ({
  id: 5, session_key: 'l2tp|joao|203.0.113.7|0x81000001|*80000001', interface: '<l2tp-joao>', started_at: ago(3600), last_seen_at: ago(30),
  last_rx: 1000, last_tx: 5000, upload_bytes: 1000, download_bytes: 5000, ...over,
});

describe('who is registered', () => {
  it('reads users without needing a password, and drops the 1970 logout', () => {
    const [u] = usersFrom([{ name: 'joao', service: 'l2tp', profile: 'default', disabled: 'false', comment: 'João Silva', 'last-logged-out': '1970-01-01 00:00:00' }], []);
    expect(u).toMatchObject({ name: 'joao', service: 'l2tp', comment: 'João Silva', disabled: false, last_logged_out: null, bound_interface: null });
  });
  it('counts a name registered twice as one user, off only when both are', () => {
    const twice = (a: string, b: string) => usersFrom([{ name: 'x', service: 'l2tp', disabled: a }, { name: 'x', service: 'pppoe', disabled: b }], []);
    expect(twice('true', 'false')).toEqual([expect.objectContaining({ service: 'pppoe', disabled: false })]);
    expect(twice('true', 'true')).toEqual([expect.objectContaining({ disabled: true })]);
  });
  it("finds a user's own server interface", () => {
    expect(usersFrom([{ name: 'joao' }], [{ name: 'l2tp-joao', user: 'joao', dynamic: 'false' }])[0]!.bound_interface).toBe('l2tp-joao');
    expect(usersFrom([{ name: 'joao' }], [{ name: '<l2tp-joao>', user: 'joao', dynamic: 'true' }])[0]!.bound_interface).toBeNull();
  });
});

describe('what a concentrator is', () => {
  const servers = (l2tp: string, pppoe: Record<string, string>[] = []) => serversFrom([pppoe, [{ enabled: l2tp }], [], [], []]);
  it('reads enabled and disabled servers', () => {
    expect(serversFrom([[{ 'service-name': 'net', interface: 'ether2', disabled: 'false' }], [{ enabled: 'yes' }], [{ enabled: 'false' }], [], []])).toEqual([
      { service: 'pppoe', name: 'net', interface: 'ether2', enabled: true },
      { service: 'l2tp', name: 'l2tp', interface: null, enabled: true },
      { service: 'pptp', name: 'pptp', interface: null, enabled: false },
    ]);
  });
  it('needs a server on with users, a PPPoE server, or someone connected', () => {
    const user = usersFrom([{ name: 'a' }], []);
    expect(isConcentrator(servers('false'), user, [])).toBe(false);
    expect(isConcentrator(servers('true'), [], [])).toBe(false);
    expect(isConcentrator(servers('true'), user, [])).toBe(true);
    expect(isConcentrator(servers('false', [{ interface: 'ether2', disabled: 'false' }]), [], [])).toBe(true);
    expect(isConcentrator(servers('false'), [], [active()])).toBe(true);
  });
});

describe('sessions between polls', () => {
  it('opens a session with what its interface has counted: rx is the upload', () => {
    const p = plan([active()], [], [iface('<l2tp-joao>', 100, 900)]);
    expect(p.opened).toEqual([expect.objectContaining({ interface: '<l2tp-joao>', upload_bytes: 100, download_bytes: 900, download_bps: null, started_at: ago(3600) })]);
  });
  it('keeps it, adds what moved and works out the speed', () => {
    const p = plan([active({ uptime: '1h30s' })], [stored()], [iface('<l2tp-joao>', 4000, 35_000)]);
    expect(p.opened).toEqual([]);
    expect(p.ended).toEqual([]);
    expect(p.kept).toEqual([expect.objectContaining({ id: 5, upload_bytes: 4000, download_bytes: 35_000, upload_bps: 800, download_bps: 8000 })]);
  });
  it('is a new session when the uptime started over, even with the same id', () => {
    const p = plan([active({ uptime: '10s' })], [stored()], [iface('<l2tp-joao>', 10, 20)]);
    expect(p.opened).toHaveLength(1);
    expect(p.ended).toEqual([{ id: 5, at: NOW }]);
  });
  it('ends one that is gone, at its last sighting when the router was not read for a while', () => {
    expect(plan([], [stored()]).ended).toEqual([{ id: 5, at: NOW }]);
    expect(plan([], [stored({ last_seen_at: ago(900) })]).ended).toEqual([{ id: 5, at: ago(900) }]);
  });
  it('counts a reset counter from zero, not as negative', () => {
    expect(plan([active()], [stored()], [iface('<l2tp-joao>', 200, 300)]).kept[0]).toMatchObject({ upload_bytes: 1200, download_bytes: 5300 });
  });
  it("starts from nothing on a user's own interface, whose counters are older than the session", () => {
    const p = plan([active()], [], [iface('l2tp-joao', 9e9, 9e9)], new Map([['joao', 'l2tp-joao']]));
    expect(p.opened[0]).toMatchObject({ interface: 'l2tp-joao', upload_bytes: 0, last_rx: 9e9 });
  });
  it("doesn't guess the traffic of a user connected twice", () => {
    const p = plan([active(), active({ '.id': '*80000002', 'session-id': '0x81000002' })], [], [iface('<l2tp-joao>', 1, 1), iface('<l2tp-joao-1>', 2, 2)]);
    expect(p.opened.map((s) => s.interface)).toEqual([null, null]);
  });
  it('totals the sample, and says when the traffic is not known yet', () => {
    expect(sampleFrom(plan([active()], [], [iface('<l2tp-joao>', 1, 1)]))).toEqual({ online: 1, pppoe: 0, l2tp: 1, upload_bps: null, download_bps: null });
    expect(sampleFrom(plan([]))).toEqual({ online: 0, pppoe: 0, l2tp: 0, upload_bps: 0, download_bps: 0 });
  });
});

describe('many clients gone at once', () => {
  it('needs the percentage and at least three people', () => {
    expect(massDrop(10, 6, 30)).toEqual({ lost: 4, percent: 40 });
    expect(massDrop(100, 80, 30)).toBeNull();
    expect(massDrop(3, 1, 30)).toBeNull();
    expect(massDrop(0, 0, 30)).toBeNull();
  });
});
