import type { RemoteAccess } from '../services/api';

/** How to use an open access: a link for web pages, an address for the rest. */
export function accessTarget(a: Pick<RemoteAccess, 'service' | 'port'>, host: string): { href?: string; text: string } {
  const h = host.includes(':') && !host.startsWith('[') ? `[${host}]` : host;
  if (a.service === 'webfig' || a.service === 'lanweb') return { href: `https://${h}:${a.port}/`, text: `https://${h}:${a.port}` };
  if (a.service === 'ssh') return { text: `ssh -p ${a.port} usuario@${host.replace(/[[\]]/g, '')}` };
  return { text: `${h}:${a.port}` };
}

export function timeLeft(expiresAt: string, now: number): string {
  const min = Math.max(0, Math.ceil((new Date(expiresAt).getTime() - now) / 60_000));
  return min >= 60 ? `${Math.floor(min / 60)} h ${min % 60} min` : `${min} min`;
}
