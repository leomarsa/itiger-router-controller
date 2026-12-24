import * as fs from 'fs';
import * as http from 'http';

/** The tunnel container's control API, over the Unix socket both share. */
const SOCKET = process.env.TUNNEL_SOCKET || '/run/itiger/tunnel.sock';

export interface TunnelPeerStatus {
  public_key: string;
  endpoint: string;
  handshake: number;
  rx: number;
  tx: number;
}

export interface TunnelStatus {
  /** Changes when the container restarts, and with it everything it knew. */
  started: number;
  configured: number;
  peers: TunnelPeerStatus[];
  forwards: Array<{ id: number; port: number }>;
}

/** Lets the tunnel container notice that this one restarted; see tunnel/main.go. */
function netns(): string {
  try { return fs.readlinkSync('/proc/self/ns/net'); } catch { return ''; }
}

function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  return new Promise((resolve, reject) => {
    const req = http.request({ socketPath: SOCKET, method, path, timeout: 10_000, headers: { 'Content-Type': 'application/json' } }, (res) => {
      const parts: Buffer[] = [];
      res.on('data', (c: Buffer) => parts.push(c));
      res.on('error', reject);
      res.on('end', () => {
        try {
          const v = JSON.parse(Buffer.concat(parts).toString('utf8')) as T & { error?: string };
          if (res.statusCode === 200) resolve(v);
          else reject(new Error(v.error ?? `tunnel: HTTP ${res.statusCode}`));
        } catch (err) {
          reject(err as Error);
        }
      });
    });
    req.on('timeout', () => req.destroy(new Error('tunnel: no answer')));
    req.on('error', reject);
    req.end(body === undefined ? undefined : JSON.stringify(body));
  });
}

export const tunnel = {
  status: () => call<TunnelStatus>('GET', `/status?netns=${encodeURIComponent(netns())}`),
  configure: (c: { private_key: string; peers: Array<{ public_key: string; preshared_key: string; address: string; endpoint: string }> }) =>
    call<{ ok: boolean }>('PUT', '/config', c),
  open: (f: { id: number; client: string; target: string; tls: boolean; expires: number }) =>
    call<{ id: number; port: number }>('POST', '/forwards', f),
  close: (id: number) => call<{ ok: boolean }>('DELETE', `/forwards/${id}`),
};
