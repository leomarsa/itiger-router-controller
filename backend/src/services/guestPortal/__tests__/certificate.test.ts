import { parseCertificate } from '../certificate';

const failed = (said: string) => parseCertificate(`failed 2026-12-27T21:00:00Z\n${said}`)?.problem;

describe("the state of the guests' page certificate", () => {
  it('reads what the entrypoint wrote, and nothing else', () => {
    expect(parseCertificate('ok 2026-12-27T21:00:00Z\n')).toEqual({ state: 'ok', at: '2026-12-27T21:00:00Z', problem: null });
    expect(parseCertificate('asking 2026-12-27T21:00:00Z')).toMatchObject({ state: 'asking' });
    for (const bad of ['', 'ok', 'ok <b>', 'done 2026-12-27T21:00:00Z']) expect(parseCertificate(bad)).toBeNull();
  });

  it("tells the reasons apart in Certbot's words", () => {
    expect(failed('  Domain: wifi.exemplo.com.br\n  Type:   connection\n  Detail: 203.0.113.9: Fetching http://wifi.exemplo.com.br/.well-known/acme-challenge/x: Timeout during connect (likely firewall problem)')).toBe('unreachable');
    expect(failed('  Type:   connection\n  Detail: 203.0.113.9: Fetching http://x/: Connection refused')).toBe('unreachable');
    expect(failed('  Type:   unauthorized\n  Detail: 203.0.113.9: Invalid response from http://x/.well-known/acme-challenge/y: 404')).toBe('other_server');
    expect(failed('  Type:   dns\n  Detail: DNS problem: NXDOMAIN looking up A for wifi.exemplo.com.br')).toBe('dns');
    expect(failed('An unexpected error occurred:\nError creating new order :: too many failed authorizations recently')).toBe('limit');
    expect(failed("requests.exceptions.ConnectionError: Max retries exceeded with url: /directory (Caused by NameResolutionError)")).toBe('offline');
    expect(failed('something new')).toBe('other');
    expect(failed('')).toBe('other');
  });
});
