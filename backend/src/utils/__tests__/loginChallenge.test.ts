/** The login page's proof of work, and how wrong passwords are counted (iTiger). */
const down = () => Promise.reject(new Error('ECONNREFUSED'));
jest.mock('../../config/redis', () => ({ limiterRedis: () => ({ eval: down, get: down, del: down }) }));
jest.mock('../../config/database', () => ({ query: jest.fn().mockResolvedValue([]) }));

import { answerQuestion, solveChallenge } from '../../test/solveChallenge';
import { limiterAddress } from '../clientIp';
import { challengeSolved, checkQuestion, difficulty, newChallenge, newQuestion, zeroBits } from '../loginChallenge';
import { blockedMinutes, MAX_TRIES, recentFailures, recordRightPassword, recordWrongPassword } from '../loginGuard';

beforeAll(() => { process.env.JWT_SECRET = 'a-strong-secret-for-tests-0123456789abcdef'; });

describe('login challenge', () => {
  it('accepts a solved challenge once', async () => {
    const answer = solveChallenge(newChallenge('ana', 0));
    expect(await challengeSolved('ana', answer)).toBe(true);
    expect(await challengeSolved('ana', answer)).toBe(false);
  });

  it('refuses another username, a late answer, a wrong number and a changed difficulty', async () => {
    const c = newChallenge('ana', 0);
    const answer = solveChallenge(c);
    expect(await challengeSolved('admin', answer)).toBe(false);
    expect(await challengeSolved('ana', answer, Date.now() + 121_000)).toBe(false);
    expect(await challengeSolved('ana', { ...answer, solution: String(Number(answer.solution) + 1) })).toBe(false);
    const easy = c.challenge.split('.').map((p, i) => (i === 2 ? '0' : p)).join('.');
    expect(await challengeSolved('ana', { ...answer, challenge: easy })).toBe(false);
    // None of those used it up.
    expect(await challengeSolved('ana', answer)).toBe(true);
  });

  it.each([undefined, null, 'x', {}, { challenge: 1, signature: [], solution: {} }])('refuses %p', async (junk) => {
    expect(await challengeSolved('ana', junk)).toBe(false);
  });

  it('gets harder with wrong passwords, up to a limit a phone can take', () => {
    expect([0, 1, 3, 15, 1e9].map(difficulty)).toEqual([14, 15, 16, 18, 19]);
    expect(zeroBits(Uint8Array.from([0, 0x10]))).toBe(11);
  });
});

describe('login question', () => {
  it('takes one answer, right or wrong', async () => {
    const q = newQuestion();
    expect(await checkQuestion(answerQuestion(q))).toBe('right');
    expect(await checkQuestion(answerQuestion(q))).toBe('invalid');
    const other = newQuestion();
    expect(await checkQuestion(answerQuestion(other, String(other.a + other.b + 1)))).toBe('wrong');
    expect(await checkQuestion(answerQuestion(other))).toBe('invalid');
  });

  it('refuses a late, changed or missing question, and a proof of work in its place', async () => {
    const q = newQuestion();
    expect(await checkQuestion(answerQuestion(q), Date.now() + 601_000)).toBe('invalid');
    const easier = q.question.split('.').map((p, i) => (i === 2 ? String(q.a + 1) : p)).join('.');
    expect(await checkQuestion({ ...answerQuestion(q), question: easier })).toBe('invalid');
    const c = newChallenge('ana', 0);
    expect(await checkQuestion({ question: c.challenge, signature: c.signature, answer: '1' })).toBe('invalid');
    for (const junk of [undefined, 'x', {}, { question: 1 }]) expect(await checkQuestion(junk)).toBe('invalid');
    expect(await checkQuestion(answerQuestion(q))).toBe('right');
  });
});

describe('wrong passwords', () => {
  it('blocks that address for that username only, and a right password clears it', async () => {
    for (let i = 0; i < MAX_TRIES; i++) {
      expect(await blockedMinutes('203.0.113.5', 'admin')).toBeNull();
      await recordWrongPassword('203.0.113.5', 'admin');
    }
    expect(await blockedMinutes('203.0.113.5', 'admin')).toBe(15);
    expect(await blockedMinutes('10.0.0.2', 'admin')).toBeNull();
    expect(await blockedMinutes('203.0.113.5', 'ana')).toBeNull();
    expect(await recentFailures('10.0.0.2', 'admin')).toBe(MAX_TRIES);
    await recordRightPassword('203.0.113.5', 'admin');
    expect(await blockedMinutes('203.0.113.5', 'admin')).toBeNull();
  });
});

it.each([
  ['10.0.0.9', '10.0.0.9'], ['::ffff:10.0.0.9', '10.0.0.9'], [undefined, 'unknown'],
  ['2001:db8:1:2:3:4:5:6', '2001:db8:1:2::/64'], ['2001:0DB8:1:2::9', '2001:db8:1:2::/64'], ['2001:db8::1', '2001:db8:0:0::/64'],
  ['::1', '0:0:0:0::/64'], ['fe80::1%eth0', 'fe80:0:0:0::/64'],
])('counts %s as %s', (ip, as) => expect(limiterAddress(ip)).toBe(as));
