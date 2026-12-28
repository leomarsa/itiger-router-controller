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
/** What is left of a sale after the refund and the fee; unknown while the fee is. */
export const netOf = (p: Pick<HotspotPayment, 'state' | 'amount_cents' | 'refunded_cents' | 'fee_cents'>): number | null =>
  ((p.state === 'paid' || p.state === 'refunded') && p.fee_cents !== null ? p.amount_cents - p.refunded_cents - p.fee_cents : null);

const reais = (cents: number): string => (cents / 100).toFixed(2).replace('.', ',');

export const CSV_HEAD = ['Número', 'Criado em', 'Pago em', 'Situação', 'Roteador', 'Plano', 'Valor (R$)', 'Devolvido (R$)', 'Taxa (R$)', 'Líquido (R$)', 'Conta', 'Código no gateway'];

/** Hands the browser a CSV file to save. */
export function saveCsv(csv: string, name: string): void {
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url; a.download = `${name}-${new Date().toISOString().slice(0, 10)}.csv`; a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** The sales as a CSV file, with ";" between columns and "," in the amounts. */
export function paymentsCsv(rows: HotspotPayment[], head: string[], state: (p: HotspotPayment) => string, when: (iso: string) => string): string {
  const lines = rows.map((p) => [
    p.number, when(p.created_at), p.paid_at ? when(p.paid_at) : '', state(p), p.place, p.plan, reais(p.amount_cents), reais(p.refunded_cents),
    p.fee_cents === null ? '' : reais(p.fee_cents), netOf(p) === null ? '' : reais(netOf(p)!), p.gateway ?? '', p.external_id ?? '',
  ].map(cell).join(';'));
  return `\ufeff${[head.map(cell).join(';'), ...lines].join('\r\n')}\r\n`;
}
