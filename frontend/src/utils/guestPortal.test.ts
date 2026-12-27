import { describe, expect, it } from 'vitest';
import type { GuestRecord } from '../services/api';
import { addressLine, daysLeft, formatCpf, formatMobile, recordText } from './guestPortal';

const address = { postal_code: '78000000', street: 'Rua das Flores', number: '10', district: '', city: 'Cuiabá', region: 'MT' };

describe('guest registrations', () => {
  it('writes numbers the way people read them', () => {
    expect(formatCpf('52998224725')).toBe('529.982.247-25');
    expect(formatMobile('65999991234')).toBe('(65) 99999-1234');
    expect(addressLine(address)).toBe('Rua das Flores, 10 · Cuiabá/MT · 78000-000');
    expect(addressLine(null)).toBe('');
  });
  it('counts whole days to a deadline', () => {
    const now = new Date(2026, 11, 27, 23, 30);
    expect(daysLeft(new Date(2026, 11, 28, 0, 10).toISOString(), now)).toBe(1);
    expect(daysLeft(new Date(2026, 11, 27, 1).toISOString(), now)).toBe(0);
    expect(daysLeft(new Date(2026, 11, 26, 23, 59).toISOString(), now)).toBe(-1);
  });
  it('hands over everything kept about a guest', () => {
    const record: GuestRecord = {
      id: 1, data: { name: 'Marina Costa', cpf: '52998224725', phone: '65999991234', address }, accepted_at: 'T1', accepted_ip: '198.51.100.7', last_access_at: 'T2',
      text: null, accesses: [{ kind: 'free', username: 'g-ab', mac: 'AA', created_at: 'T1' }],
      connections: [{ mac: 'AA', ip: '10.5.50.2', started_at: 'T1', last_seen_at: 'T3', ended_at: null, downloaded: 1048576, uploaded: 0 }],
      purchases: [{ number: 'AbCdEfGh', plan: 'Um dia', amount_cents: 800, paid_at: 'T4', created_at: 'T1' }] as GuestRecord['purchases'], usage: [],
    };
    const text = recordText(record, (d) => d);
    for (const part of ['Marina Costa', '529.982.247-25', '(65) 99999-1234', 'Rua das Flores', 'T1, IP 198.51.100.7', 'T1 | g-ab | AA', 'T1 | T3 | 10.5.50.2 | AA', 'T4 | Um dia | R$\u00a08,00 | pago | AbCdEfGh']) expect(text).toContain(part);
  });
});
