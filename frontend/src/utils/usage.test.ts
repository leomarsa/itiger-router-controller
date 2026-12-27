import { describe, expect, it } from 'vitest';
import { span, timeLeft } from './usage';

const NOW = new Date('2026-01-02T12:00:00Z').getTime();
const use = { state: 'active' as const, ends_at: null, left_seconds: null, total_seconds: 86_400 };

describe('usage of an access', () => {
  it('says a time in its two largest units', () => {
    expect([0, 59, 60, 3600, 12_000, 86_400, 86_400 + 7200, 6 * 86_400 + 59].map(span))
      .toEqual(['0 min', '0 min', '1 min', '1 h', '3 h 20 min', '1 d', '1 d 2 h', '6 d']);
  });
  it('knows what is left on the clock, of the time online, and before the first use', () => {
    expect(timeLeft({ ...use, ends_at: '2026-01-02T18:00:00Z' }, NOW)).toEqual({ seconds: 21_600, how: 'clock', share: 0.25 });
    expect(timeLeft({ ...use, left_seconds: 43_200 }, NOW)).toEqual({ seconds: 43_200, how: 'online', share: 0.5 });
    expect(timeLeft({ ...use, left_seconds: 43_200, ends_at: '2026-01-02T18:00:00Z' }, NOW)).toEqual({ seconds: 21_600, how: 'online', share: 0.25 });
    expect(timeLeft({ ...use, left_seconds: 3600, ends_at: '2026-01-02T18:00:00Z' }, NOW)).toMatchObject({ seconds: 3600, how: 'online' });
    expect(timeLeft({ ...use, state: 'unused' }, NOW)).toEqual({ seconds: 86_400, how: 'unused', share: 1 });
    expect(timeLeft({ ...use, ends_at: '2026-01-02T18:00:00Z', total_seconds: null }, NOW)?.share).toBeNull();
  });
  it('has nothing to say of what ended or has no limit', () => {
    expect(timeLeft({ ...use, state: 'ended', ends_at: '2026-01-02T18:00:00Z' }, NOW)).toBeNull();
    expect(timeLeft({ ...use, total_seconds: null }, NOW)).toBeNull();
  });
});
