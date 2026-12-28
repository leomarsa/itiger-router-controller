import { describe, expect, it } from 'vitest';
import type { HotspotPayment } from '../services/api';
import { paymentsCsv, periodStart } from './payments';

describe('payments', () => {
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
