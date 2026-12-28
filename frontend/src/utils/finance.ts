import { LOCALE } from '../i18n/language';
import type { FinanceBucket, FinanceMoney } from '../services/api';

export type FinancePeriod = 'today' | '7' | '30' | 'month' | 'last' | 'year' | 'all' | 'custom';
export const FINANCE_PERIODS: Record<FinancePeriod, string> = {
  today: 'Hoje', 7: 'Últimos 7 dias', 30: 'Últimos 30 dias', month: 'Este mês', last: 'Mês passado', year: 'Este ano', all: 'Desde o início', custom: 'Escolher as datas',
};
/** `to` is where it ends, not included. The previous one is as long, up to the same point. */
export interface Span { from: Date | null; to: Date; previous: [Date, Date] | null }

const day = (d: Date, days = 0) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + days);
const earliest = (a: Date, b: Date) => (a < b ? a : b);
/** "2026-01-31" as midnight on this computer. */
const midnight = (text: string): Date | null => {
  const [y, m, d] = text.split('-').map(Number);
  const at = /^\d{4}-\d\d-\d\d$/.test(text) ? new Date(y!, m! - 1, d) : null;
  return at && at.getFullYear() > 1999 ? at : null;
};

/** The dates of a period; null when the chosen ones make none. */
export function spanOf(period: FinancePeriod, custom: { from: string; to: string }, now = new Date()): Span | null {
  const y = now.getFullYear();
  const m = now.getMonth();
  // The same time of an earlier period, never past its end.
  const soFar = (from: Date, before: Date): Span => ({ from, to: now, previous: [before, earliest(new Date(before.getTime() + (now.getTime() - from.getTime())), from)] });
  switch (period) {
    case 'all': return { from: null, to: now, previous: null };
    case 'today': return soFar(day(now), day(now, -1));
    case '7': case '30': return soFar(day(now, 1 - Number(period)), day(now, 1 - 2 * Number(period)));
    case 'month': return soFar(new Date(y, m, 1), new Date(y, m - 1, 1));
    case 'year': return soFar(new Date(y, 0, 1), new Date(y - 1, 0, 1));
    case 'last': return { from: new Date(y, m - 1, 1), to: new Date(y, m, 1), previous: [new Date(y, m - 2, 1), new Date(y, m - 1, 1)] };
    case 'custom': {
      const from = midnight(custom.from);
      const last = midnight(custom.to);
      if (!from || !last || last < from) return null;
      const days = Math.round((day(last, 1).getTime() - from.getTime()) / 86_400_000);
      return { from, to: day(last, 1), previous: [day(from, -days), from] };
    }
  }
}

/** The steps that give a readable chart: not one bar, nor hundreds. The first is the usual one. */
export function bucketsFor(span: Span): FinanceBucket[] {
  if (!span.from) return ['month', 'week'];
  const days = (span.to.getTime() - span.from.getTime()) / 86_400_000;
  if (days <= 14) return ['day'];
  if (days <= 62) return ['day', 'week'];
  if (days <= 124) return ['week', 'day', 'month'];
  return ['month', 'week'];
}

const two = (n: number) => String(n).padStart(2, '0');
const key = (d: Date, bucket: FinanceBucket) => `${d.getFullYear()}-${two(d.getMonth() + 1)}${bucket === 'month' ? '' : `-${two(d.getDate())}`}`;
/** A day as a date field writes it, "2026-01-31". */
export const dayName = (d: Date): string => key(d, 'day');
const dateOf = (name: string) => { const [y, m, d] = name.split('-').map(Number); return new Date(y!, m! - 1, d ?? 1); };
export const NOTHING: FinanceMoney = { sales: 0, gross_cents: 0, fee_cents: 0, refunded_cents: 0, net_cents: 0, no_fee: 0 };

/** Every step of the period in order, those with `nothing` included. */
export function timeline<T extends object>(series: (T & { name: string })[], span: Span, bucket: FinanceBucket, nothing: T): (T & { name: string })[] {
  const start = span.from ?? (series[0] && dateOf(series[0].name));
  if (!start) return [];
  const found = new Map(series.map((g) => [g.name, g]));
  const steps: (T & { name: string })[] = [];
  let at = bucket === 'month' ? new Date(start.getFullYear(), start.getMonth(), 1) : bucket === 'week' ? day(start, -((start.getDay() + 6) % 7)) : day(start);
  while (at < span.to && steps.length < 1000) {
    const name = key(at, bucket);
    steps.push(found.get(name) ?? { ...nothing, name });
    at = bucket === 'month' ? new Date(at.getFullYear(), at.getMonth() + 1, 1) : day(at, bucket === 'week' ? 7 : 1);
  }
  return steps;
}

/** A step as the axis shows it, or in full. */
export function stepName(name: string, bucket: FinanceBucket, full = false): string {
  const d = dateOf(name);
  if (bucket === 'month') return full ? d.toLocaleDateString(LOCALE, { month: 'long', year: 'numeric' }) : `${d.toLocaleDateString(LOCALE, { month: 'short' }).replace('.', '')}/${two(d.getFullYear() % 100)}`;
  const date = d.toLocaleDateString(LOCALE, { day: '2-digit', month: '2-digit', ...(full && { year: 'numeric' }) });
  return bucket === 'week' && full ? `Semana de ${date}` : date;
}

/** How much it changed, in percent; null with nothing to compare with. */
export const change = (now: number, before: number | undefined): number | null => (before ? Math.round(((now - before) / Math.abs(before)) * 100) : null);
