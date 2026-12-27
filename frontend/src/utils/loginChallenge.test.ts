import { expect, it, vi } from 'vitest';

vi.mock('../services/api', () => ({ authApi: {} }));
import { sha256, solve } from './loginChallenge';

const hex = (words: Int32Array) => [...words].map((n) => (n >>> 0).toString(16).padStart(8, '0')).join('');
const reference = async (text: string) =>
  [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))].map((b) => b.toString(16).padStart(2, '0')).join('');

it('hashes like the server does, across block boundaries', async () => {
  for (let n = 0; n < 200; n++) {
    const text = 'x7.'.repeat(70).slice(0, n);
    expect(hex(sha256(text))).toBe(await reference(text));
  }
});

it('finds a number with enough zero bits', async () => {
  const challenge = 'nonce.user.12.1700000000';
  const n = await solve({ challenge, bits: 12, signature: '' });
  expect(await reference(`${challenge}.${n}`)).toMatch(/^000/);
});
