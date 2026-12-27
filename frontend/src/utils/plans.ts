const BRL = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
/** Pix is only in reais, whatever the panel's language. */
export const money = (cents: number): string => BRL.format(cents / 100);

/** "5", "5,5", "5.50" or "1.234,56" in cents; null for anything else. */
export function toCents(text: string): number | null {
  const clean = text.replace(/R\$|\s/g, '');
  const m = /^(\d{1,3}(?:\.\d{3})+|\d+)(?:,(\d{1,2}))?$/.exec(clean) ?? /^(\d+)\.(\d{1,2})$/.exec(clean);
  if (!m) return null;
  return Number(m[1]!.replace(/\./g, '')) * 100 + Number((m[2] ?? '').padEnd(2, '0'));
}

export const UNITS = { minutes: 1, hours: 60, days: 1440 } as const;
export type Unit = keyof typeof UNITS;

/** The largest unit that says it in a whole number: 1440 is 1 day, 90 is 90 minutes. */
export function splitMinutes(minutes: number): { amount: number; unit: Unit } {
  const unit: Unit = minutes % UNITS.days === 0 ? 'days' : minutes % UNITS.hours === 0 ? 'hours' : 'minutes';
  return { amount: minutes / UNITS[unit], unit };
}

/** `list` with `from` moved one place up (-1) or down (1). */
export function moved<T>(list: readonly T[], from: number, by: -1 | 1): T[] {
  const next = [...list];
  const [item] = next.splice(from, 1);
  next.splice(from + by, 0, item!);
  return next;
}
