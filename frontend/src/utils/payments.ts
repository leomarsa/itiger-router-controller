import type { HotspotPayment } from '../services/api';

export type Period = 'today' | '7' | '30' | 'month' | 'all';
export const PERIODS: Record<Period, string> = { today: 'Hoje', 7: 'Últimos 7 dias', 30: 'Últimos 30 dias', month: 'Este mês', all: 'Desde o início' };

/** Where a period starts, at midnight on this computer; null for everything. */
export function periodStart(period: Period, now = new Date()): string | null {
  if (period === 'all') return null;
  const day = period === 'month' ? 1 : now.getDate() - (period === 'today' ? 0 : Number(period) - 1);
  return new Date(now.getFullYear(), now.getMonth(), day).toISOString();
}

/** A cell as a spreadsheet in Brazil reads it, and never as a formula. */
function cell(value: string): string {
  const text = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[;"\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}
const reais = (cents: number): string => (cents / 100).toFixed(2).replace('.', ',');

/** The sales as a CSV file, with ";" between columns and "," in the amounts. */
export function paymentsCsv(rows: HotspotPayment[], head: string[], state: (p: HotspotPayment) => string, when: (iso: string) => string): string {
  const lines = rows.map((p) => [
    p.number, when(p.created_at), p.paid_at ? when(p.paid_at) : '', state(p), p.place, p.plan, reais(p.amount_cents), reais(p.refunded_cents), p.gateway ?? '', p.external_id ?? '',
  ].map(cell).join(';'));
  return `\ufeff${[head.map(cell).join(';'), ...lines].join('\r\n')}\r\n`;
}
