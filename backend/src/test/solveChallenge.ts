import { createHash } from 'crypto';
import { zeroBits, type LoginChallenge } from '../utils/loginChallenge';

/** Answers a login challenge as the browser does. */
export function solveChallenge(c: LoginChallenge): { challenge: string; signature: string; solution: string } {
  for (let n = 0; ; n++) {
    if (zeroBits(createHash('sha256').update(`${c.challenge}.${n}`).digest()) >= c.bits) {
      return { challenge: c.challenge, signature: c.signature, solution: String(n) };
    }
  }
}
