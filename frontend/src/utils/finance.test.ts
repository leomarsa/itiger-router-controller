import { describe, expect, it } from 'vitest';
import { bucketsFor, change, NOTHING, spanOf, timeline } from './finance';

const none = { from: '', to: '' };
const now = new Date(2026, 2, 31, 15);

describe('finance', () => {
  it('compares a period with the one before, up to the same point', () => {
    expect(spanOf('today', none, now)).toEqual({ from: new Date(2026, 2, 31), to: now, previous: [new Date(2026, 2, 30), new Date(2026, 2, 30, 15)] });
    expect(spanOf('7', none, now)).toEqual({ from: new Date(2026, 2, 25), to: now, previous: [new Date(2026, 2, 18), new Date(2026, 2, 24, 15)] });
    // February has no 31st: it ends where March starts.
    expect(spanOf('month', none, now)!.previous).toEqual([new Date(2026, 1, 1), new Date(2026, 2, 1)]);
    expect(spanOf('last', none, new Date(2026, 0, 5))).toEqual({ from: new Date(2025, 11, 1), to: new Date(2026, 0, 1), previous: [new Date(2025, 10, 1), new Date(2025, 11, 1)] });
    expect(spanOf('all', none, now)!.previous).toBeNull();
  });
  it('takes the dates chosen, both included', () => {
    expect(spanOf('custom', { from: '2026-03-10', to: '2026-03-12' }, now)).toEqual({ from: new Date(2026, 2, 10), to: new Date(2026, 2, 13), previous: [new Date(2026, 2, 7), new Date(2026, 2, 10)] });
    for (const bad of [none, { from: '2026-03-12', to: '2026-03-10' }, { from: '0002-03-12', to: '2026-03-10' }]) expect(spanOf('custom', bad, now)).toBeNull();
  });
  it('shows the days, weeks and months without a sale too', () => {
    const sold = { ...NOTHING, name: '2026-03-30', sales: 1 };
    const week = spanOf('7', none, now)!;
    expect(timeline([sold], week, 'day', NOTHING).map((g) => [g.name, g.sales])).toEqual([['2026-03-25', 0], ['2026-03-26', 0], ['2026-03-27', 0], ['2026-03-28', 0], ['2026-03-29', 0], ['2026-03-30', 1], ['2026-03-31', 0]]);
    expect(timeline([sold], week, 'week', NOTHING).map((g) => [g.name, g.sales])).toEqual([['2026-03-23', 0], ['2026-03-30', 1]]);
    expect(timeline([{ ...sold, name: '2025-12' }], spanOf('all', none, now)!, 'month', NOTHING).map((g) => g.name)).toEqual(['2025-12', '2026-01', '2026-02', '2026-03']);
    expect(timeline([], spanOf('all', none, now)!, 'month', NOTHING)).toEqual([]);
    expect(bucketsFor(week)).toEqual(['day']);
  });
  it('says how much it changed only against something', () => {
    expect([change(150, 100), change(50, 100), change(5, 0), change(5, undefined)]).toEqual([50, -50, null, null]);
  });
});
