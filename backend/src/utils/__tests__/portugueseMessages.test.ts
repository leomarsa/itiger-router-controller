import MESSAGES from '../portugueseMessages.json';
import { toPortuguese } from '../portugueseMessages';

const places = (s: string) => new Set(s.match(/\{\d+\}/g));

describe('toPortuguese', () => {
  it('never uses a value the message does not have', () => {
    for (const [en, pt] of Object.entries(MESSAGES)) {
      for (const p of places(pt)) expect({ en, has: places(en).has(p) }).toEqual({ en, has: true });
    }
  });
  it('recognises every message with its values in place, and not a shorter one inside it', () => {
    const filled = (s: string) => s.replace(/\{(\d+)\}/g, 'X$1');
    for (const [en, pt] of Object.entries(MESSAGES)) expect(toPortuguese(filled(en))).toBe(filled(pt));
  });
  it('translates values that are messages, and leaves other text alone', () => {
    expect(toPortuguese('br1 has no recent backup')).toBe('br1 não tem backup recente');
    expect(toPortuguese('Last backup 3h ago.')).toBe('Último backup há 3 h.');
    for (const t of ['', 'Matriz', 'user admin logged in from 192.0.2.1 via winbox']) expect(toPortuguese(t)).toBe(t);
  });
});
