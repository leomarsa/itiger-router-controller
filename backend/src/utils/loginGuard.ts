/**
 * Wrong passwords (iTiger). The per-address limit alone allowed 14 thousand
 * tries a day from one address, and said nothing about the account.
 *
 * Only an address and username together are ever blocked, and only for a
 * quarter hour, so someone hammering "admin" from elsewhere can't lock the real
 * administrator out. Tries spread over many addresses or usernames aren't
 * blocked but make the login challenge harder (loginChallenge.ts).
 */
import { countHit, forgetHits, hitsSoFar } from '../middleware/rateLimitRedis';
import { limiterAddress } from './clientIp';
import { usernameKey } from './loginChallenge';

export const MAX_TRIES = 5;
const WINDOW_S = 15 * 60;

const pairKey = (ip: string | undefined, username: string) => `login:try:${usernameKey(username)}:${limiterAddress(ip)}`;
const ipKey = (ip: string | undefined) => `login:wrong:ip:${limiterAddress(ip)}`;
const accountKey = (username: string) => `login:wrong:account:${usernameKey(username)}`;

/**
 * Count a try before the password is checked, so many at once can't slip past.
 * Returns the minutes left when this address has used up its tries.
 */
export async function blockedMinutes(ip: string | undefined, username: string): Promise<number | null> {
  const { count, ttlMs } = await countHit(pairKey(ip, username), WINDOW_S);
  return count > MAX_TRIES ? Math.max(1, Math.ceil(ttlMs / 60_000)) : null;
}

export async function recordWrongPassword(ip: string | undefined, username: string): Promise<void> {
  await Promise.all([countHit(ipKey(ip), WINDOW_S), countHit(accountKey(username), WINDOW_S)]);
}

export async function recordRightPassword(ip: string | undefined, username: string): Promise<void> {
  await forgetHits(pairKey(ip, username));
}

/** Wrong passwords lately, from this address or on this username, whichever is more. */
export async function recentFailures(ip: string | undefined, username: string): Promise<number> {
  return Math.max(...await Promise.all([hitsSoFar(ipKey(ip)), hitsSoFar(accountKey(username))]));
}
