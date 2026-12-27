/**
 * Proof of work for the login page (iTiger). Before each password try the
 * browser must find a number whose SHA-256 starts with some zero bits. A person
 * waits a fraction of a second; a bot pays it on every guess, and pays more as
 * wrong passwords pile up. Nothing leaves the network, so it also works on an
 * install with no internet, which reCAPTCHA and the like don't.
 *
 * Each challenge is signed, tied to the username it was asked for, good for two
 * minutes and for a single try.
 */
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'crypto';
import { countHit } from '../middleware/rateLimitRedis';
import { jwtSigningSecret, jwtVerifierSecrets } from './secrets';

const TTL_S = 120;
const BASE_BITS = 14;
/** Around half a million hashes: one to three seconds on a phone. */
const MAX_BITS = 19;

export interface LoginChallenge { challenge: string; bits: number; signature: string }

/** Harder with each doubling of the wrong passwords seen lately. */
export const difficulty = (failures: number): number =>
  Math.min(MAX_BITS, BASE_BITS + (failures > 0 ? Math.ceil(Math.log2(failures + 1)) : 0));

const sha256 = (s: string) => createHash('sha256').update(s).digest();
export const usernameKey = (username: string): string => sha256(username).toString('base64url').slice(0, 22);
const sign = (challenge: string, secret: string) => createHmac('sha256', secret).update(`login-challenge:${challenge}`).digest('base64url');

export function newChallenge(username: string, failures: number, now = Date.now()): LoginChallenge {
  const bits = difficulty(failures);
  const challenge = [randomBytes(16).toString('base64url'), usernameKey(username), bits, Math.floor(now / 1000) + TTL_S].join('.');
  return { challenge, bits, signature: sign(challenge, jwtSigningSecret()) };
}

/** How many zero bits a hash starts with. */
export function zeroBits(hash: Uint8Array): number {
  let n = 0;
  for (const byte of hash) {
    if (byte !== 0) return n + Math.clz32(byte) - 24;
    n += 8;
  }
  return n;
}

const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

/** True once for an answered challenge asked for this username; false for anything else. */
export async function challengeSolved(username: string, answer: unknown, now = Date.now()): Promise<boolean> {
  const { challenge, signature, solution } = (answer ?? {}) as Record<string, unknown>;
  if (typeof challenge !== 'string' || typeof signature !== 'string' || typeof solution !== 'string') return false;
  if (challenge.length > 200 || !/^[\w-]{43}$/.test(signature) || !/^\d{1,12}$/.test(solution)) return false;
  if (!jwtVerifierSecrets().some((secret) => same(sign(challenge, secret), signature))) return false;
  const [nonce, user, bits, expires] = challenge.split('.');
  if (user !== usernameKey(username) || Number(expires) * 1000 < now) return false;
  if (zeroBits(sha256(`${challenge}.${solution}`)) < Number(bits)) return false;
  return (await countHit(`login:challenge:${nonce}`, TTL_S)).count === 1;
}
