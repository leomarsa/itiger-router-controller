import { describe, expect, it } from 'vitest';
import type { HotspotPayment } from '../services/api';
import { chargesOf, paymentsCsv, periodStart, waitLabel } from './payments';

describe('payments', () => {
  it('counts what became of the charges, those still waiting apart', () => {
    const states = [{ name: 'paid', count: 5, cents: 4000, refunded_cents: 300 }, { name: 'refunded', count: 1, cents: 800, refunded_cents: 800 },
      { name: 'expired', count: 3, cents: 2400, refunded_cents: 0 }, { name: 'pending', count: 9, cents: 9000, refunded_cents: 0 }, { name: 'failed', count: 2, cents: 100, refunded_cents: 0 }] as const;
    expect(chargesOf({ states: [...states] })).toEqual({ received: 3700, paid: 6, expired: 3, lost: 2400, closed: 9, rate: 67 });
    expect(chargesOf({ states: [] })).toMatchObject({ received: 0, rate: null });
    expect([waitLabel(45.4), waitLabel(130), waitLabel(120), waitLabel(3900), waitLabel(3600)]).toEqual(['45 s', '2 min 10 s', '2 min', '1 h 5 min', '1 h']);
  });
  it('starts a period at midnight, today included', () => {
    const now = new Date(2026, 0, 3, 15);
    expect(periodStart('today', now)).toBe(new Date(2026, 0, 3).toISOString());
    expect(periodStart('7', now)).toBe(new Date(2025, 11, 28).toISOString());
    expect(periodStart('month', now)).toBe(new Date(2026, 0, 1).toISOString());
    expect(periodStart('all', now)).toBeNull();
  });
  it('writes a file a spreadsheet reads, with no formula in it', () => {
    const sale = { number: 'AbC', created_at: 'T1', paid_at: 'T2', state: 'paid', place: 'Praça; centro', plan: '=1+1', amount_cents: 2990, refunded_cents: 0, fee_cents: 30, gateway: null, external_id: 'ORD1' } as HotspotPayment;
    expect(paymentsCsv([sale], ['A', 'B'], (p) => p.state, (d) => d)).toBe('\ufeffA;B\r\nAbC;T1;T2;paid;"Praça; centro";\'=1+1;29,90;0,00;0,30;29,60;;ORD1\r\n');
  });
});
