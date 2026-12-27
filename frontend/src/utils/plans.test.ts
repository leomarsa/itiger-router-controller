import { describe, expect, it } from 'vitest';
import { money, moved, splitMinutes, toCents } from './plans';

describe('plans', () => {
  it('reads a price the ways people write it', () => {
    for (const [text, cents] of [['5', 500], ['5,5', 550], ['5,90', 590], ['5.90', 590], ['R$ 1.234,56', 123456], ['1.234', 123400], ['0,29', 29]] as const) {
      expect(toCents(text)).toBe(cents);
    }
    for (const text of ['', 'grátis', '5,999', '-5', '5,', '1.23.4', '1e3']) expect(toCents(text)).toBeNull();
    expect(money(590).replace(/\s/g, ' ')).toBe('R$ 5,90');
  });
  it('says a duration in its largest whole unit', () => {
    expect([1440, 90, 120, 10080].map(splitMinutes)).toEqual([
      { amount: 1, unit: 'days' }, { amount: 90, unit: 'minutes' }, { amount: 2, unit: 'hours' }, { amount: 7, unit: 'days' }]);
  });
  it('moves one plan at a time', () => {
    expect(moved(['a', 'b', 'c'], 1, -1)).toEqual(['b', 'a', 'c']);
    expect(moved(['a', 'b', 'c'], 1, 1)).toEqual(['a', 'c', 'b']);
  });
});
