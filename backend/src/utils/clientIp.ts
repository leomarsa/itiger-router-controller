import { isIPv6 } from 'net';

/**
 * The client address behind nginx, by the same rule Express uses for req.ip
 * with `trust proxy` = 1: the last entry nginx appended to X-Forwarded-For,
 * which is the address nginx itself saw. Earlier entries are whatever the
 * client sent and are not trusted. Without a header, the socket's own peer.
 *
 * Terminal sessions used to be audited with the socket's peer address, which
 * is always the nginx container (outside review P2-33).
 */
export function clientIpBehindProxy(forwardedFor: string | string[] | undefined, peer: string | undefined): string {
  const header = Array.isArray(forwardedFor) ? forwardedFor.join(',') : forwardedFor;
  const last = header?.split(',').map((s) => s.trim()).filter(Boolean).at(-1);
  return (last || peer || '').replace(/^::ffff:/, '');
}

/**
 * The address the request limits count by. One IPv6 customer gets a whole /64,
 * so counting single addresses let anyone start afresh with each request.
 */
export function limiterAddress(ip: string | undefined): string {
  const address = (ip ?? '').replace(/^::ffff:(?=\d+\.)/i, '');
  if (!isIPv6(address)) return address || 'unknown';
  const [head, tail] = address.split('%')[0].split('::');
  const left = head ? head.split(':') : [];
  const right = tail ? tail.split(':') : [];
  // A dotted IPv4 at the end fills two groups; it is never in the first four.
  const zeros = 8 - left.length - right.length - (address.includes('.') ? 1 : 0);
  const groups = tail === undefined ? left : [...left, ...Array<string>(Math.max(0, zeros)).fill('0'), ...right];
  return `${groups.slice(0, 4).map((g) => parseInt(g, 16).toString(16)).join(':')}::/64`;
}
