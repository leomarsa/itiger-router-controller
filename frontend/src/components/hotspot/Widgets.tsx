import type { ReactNode } from 'react';
import clsx from 'clsx';
import { ArrowDown, ArrowUp, Minus, type LucideIcon } from 'lucide-react';
import type { FinanceBucket } from '../../services/api';
import { LOCALE } from '../../i18n/language';

export const count = (n: number) => n.toLocaleString(LOCALE);

/** How much a number changed. `good`: more of it is good news; without it, neither good nor bad. `unit`: points for a rate. */
export function Delta({ percent, same, good, unit = '%' }: { percent: number | null; same: boolean; good: boolean; unit?: string }) {
  if (percent === null && !same) return <span className="text-ink-3">Sem comparação</span>;
  const p = percent ?? 0;
  const Icon = p > 0 ? ArrowUp : p < 0 ? ArrowDown : Minus;
  return (
    <span className={clsx('inline-flex items-center gap-1 font-medium', !good || p === 0 ? 'text-ink-3' : p > 0 ? 'text-green-700 dark:text-green-400' : 'text-red-700 dark:text-red-400')}>
      <Icon className="w-3.5 h-3.5" aria-hidden /><span className="sr-only">{p > 0 ? 'Subiu' : p < 0 ? 'Caiu' : 'Igual'}</span>{`${Math.abs(p)}${unit}`}
    </span>
  );
}

export function Choice<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: Record<T, string>; onChange: (v: T) => void }) {
  return (
    <div role="group" aria-label={label} className="flex gap-1 rounded-lg border border-line p-0.5">
      {(Object.keys(options) as T[]).map((o) => (
        <button key={o} aria-pressed={o === value} onClick={() => onChange(o)}
          className={clsx('px-2.5 py-1 rounded-md text-xs font-medium', o === value ? 'bg-surface-3 text-ink' : 'text-ink-3 hover:text-ink')}>{options[o]}</button>
      ))}
    </div>
  );
}

export const BUCKETS: Record<FinanceBucket, string> = { day: 'Dia', week: 'Semana', month: 'Mês' };
/** By day, week or month, whichever the period allows; nothing when there is one way only. */
export const GroupBy = ({ steps, value, onChange }: { steps: FinanceBucket[]; value: FinanceBucket; onChange: (b: FinanceBucket) => void }) => (steps.length > 1 && (
  <Choice label="Agrupar por" value={value} options={Object.fromEntries((['day', 'week', 'month'] as const).filter((b) => steps.includes(b)).map((b) => [b, BUCKETS[b]])) as Record<FinanceBucket, string>} onChange={onChange} />
));

/** One number at the top of a tab, with what it means; `side` is a small drawing of it. */
export const Tile = ({ name, value, note, icon: Icon, side }: { name: string; value: string; note: ReactNode; icon?: LucideIcon; side?: ReactNode }) => (
  <div className="card p-5 flex items-start justify-between gap-4 min-w-0">
    <div className="min-w-0">
      <p className="text-sm text-ink-3">{name}</p>
      <p className="mt-1 text-2xl font-semibold tracking-tight text-ink break-words">{value}</p>
      <div className="mt-1.5 flex flex-wrap items-center gap-x-2 text-xs text-ink-3">{note}</div>
    </div>
    {side ?? (Icon && <span className="grid place-items-center w-10 h-10 shrink-0 rounded-xl bg-surface-2 text-ink-3" aria-hidden><Icon className="w-5 h-5" /></span>)}
  </div>
);

/** A share of a whole as a ring; the number is beside it. */
export function Ring({ share }: { share: number }) {
  const around = 2 * Math.PI * 20;
  return (
    <svg viewBox="0 0 48 48" className="w-14 h-14 shrink-0 -rotate-90" aria-hidden>
      <circle cx="24" cy="24" r="20" fill="none" strokeWidth="6" stroke="var(--surface-3)" />
      {share > 0 && <circle cx="24" cy="24" r="20" fill="none" strokeWidth="6" stroke="var(--good)" strokeLinecap={share < 1 ? 'round' : 'butt'} strokeDasharray={`${share * around} ${around}`} />}
    </svg>
  );
}

export interface Part<K extends string> { key: K; name: string; count: number; note?: string; color: string; icon: LucideIcon }

/** What a list is made of, by state. Picking one shows only it in the list below; picking it again shows all. */
export function Breakdown<K extends string>({ title, parts, value, onChange }: { title: string; parts: Part<K>[]; value: K | ''; onChange: (key: K | '') => void }) {
  const total = parts.reduce((n, p) => n + p.count, 0);
  const some = parts.filter((p) => p.count > 0);
  return (
    <section className="card p-4 flex flex-col" aria-label={title}>
      <h2 className="text-sm font-semibold text-ink">{title}</h2>
      <p className="text-xs text-ink-3">Toque em uma para filtrar a lista.</p>
      <div className="mt-4 flex gap-0.5 h-2.5 rounded-full overflow-hidden bg-surface-3" aria-hidden>
        {some.map((p) => <div key={p.key} className={clsx('transition-opacity', value && value !== p.key && 'opacity-30')} style={{ flexGrow: p.count, minWidth: 4, background: p.color }} />)}
      </div>
      <ul className="mt-3 -mx-2 space-y-0.5">
        {parts.map((p) => (
          <li key={p.key}>
            <button aria-pressed={value === p.key} disabled={p.count === 0 && value !== p.key} onClick={() => onChange(value === p.key ? '' : p.key)}
              className={clsx('w-full flex items-center gap-2.5 rounded-lg px-2 py-2 text-sm text-left transition-colors enabled:hover:bg-surface-2 disabled:opacity-50', value === p.key && 'bg-surface-3')}>
              <p.icon className="w-4 h-4 shrink-0" style={{ color: p.color }} aria-hidden />
              <span className="min-w-0 flex-1 text-ink-2">{p.name}{p.note && <span className="ml-2 text-xs text-ink-3 whitespace-nowrap">{p.note}</span>}</span>
              <span className="font-medium text-ink tabular-nums">{count(p.count)}</span>
              <span className="w-10 text-right text-xs text-ink-3 tabular-nums">{`${total ? Math.round((p.count / total) * 100) : 0}%`}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
