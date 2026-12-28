import { useId, useState, type ReactNode } from 'react';
import type { FinanceBucket, FinanceFilter } from '../../services/api';
import type { Device } from '../../types';
import { bucketsFor, dayName, FINANCE_PERIODS, spanOf, type FinancePeriod } from '../../utils/finance';

/** The clock starts again each minute, so an open panel keeps up without asking anew at every render. */
const minute = () => new Date(Math.floor(Date.now() / 60_000) * 60_000 + 60_000);

/** Which sales the money tabs show. The page keeps it, so it stays when the tab changes. */
export function useSalesFilter() {
  const [period, setPeriod] = useState<FinancePeriod>('30');
  const [custom, setCustom] = useState({ from: '', to: '' });
  const [router, setRouter] = useState<number | null>(null);
  const [test, setTest] = useState(false);
  const [wanted, setBucket] = useState<FinanceBucket | null>(null);

  const span = spanOf(period, custom, minute());
  const steps = span ? bucketsFor(span) : (['day'] as FinanceBucket[]);
  const bucket = wanted && steps.includes(wanted) ? wanted : steps[0]!;
  // The dates to change start as the ones on the screen.
  const choose = (next: FinancePeriod) => {
    if (next === 'custom' && !custom.from) setCustom({ from: dayName(span?.from ?? new Date()), to: dayName(new Date(span ? span.to.getTime() - 1 : Date.now())) });
    setPeriod(next);
  };
  const filter: FinanceFilter | null = span && {
    from: span.from?.toISOString() ?? null, to: span.to.toISOString(), previous_from: span.previous?.[0].toISOString() ?? null, previous_to: span.previous?.[1].toISOString() ?? null,
    device_id: router, test, bucket, time_zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
  };
  /** What was chosen, without the clock that moves inside the filter. */
  const chosen = [period, custom.from, custom.to, router, test] as const;
  return { period, choose, custom, setCustom, router, setRouter, test, setTest, span, steps, bucket, setBucket, filter, chosen };
}
export type SalesFilter = ReturnType<typeof useSalesFilter>;

/** The bar with the period, the router and the kind of sale; `children` are the buttons. */
export function SalesFilterBar({ sales: s, routers, children }: { sales: SalesFilter; routers: Device[]; children: ReactNode }) {
  const id = useId();
  return (
    <>
      <div className="card p-4 flex flex-wrap items-end gap-3">
        <div className="w-full sm:w-48">
          <label className="label" htmlFor={`${id}-period`}>Período</label>
          <select id={`${id}-period`} className="input w-full" value={s.period} onChange={(e) => s.choose(e.target.value as FinancePeriod)}>
            {(['today', '7', '30', 'month', 'last', 'year', 'all', 'custom'] as FinancePeriod[]).map((p) => <option key={p} value={p}>{FINANCE_PERIODS[p]}</option>)}
          </select>
        </div>
        {s.period === 'custom' && (['from', 'to'] as const).map((side) => (
          <div key={side} className="flex-1 sm:flex-none min-w-0">
            <label className="label" htmlFor={`${id}-${side}`}>{side === 'from' ? 'De' : 'Até'}</label>
            <input id={`${id}-${side}`} type="date" className="input w-full" value={s.custom[side]} onChange={(e) => s.setCustom({ ...s.custom, [side]: e.target.value })} />
          </div>
        ))}
        <div className="flex-[3] min-w-0 sm:flex-none sm:w-52">
          <label className="label" htmlFor={`${id}-router`}>Roteador</label>
          <select id={`${id}-router`} className="input w-full" value={s.router ?? ''} onChange={(e) => s.setRouter(Number(e.target.value) || null)}>
            <option value="">Todos os roteadores</option>
            {routers.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
          </select>
        </div>
        <div className="flex-[2] min-w-0 sm:flex-none sm:w-36">
          <label className="label" htmlFor={`${id}-test`}>Vendas</label>
          <select id={`${id}-test`} className="input w-full" value={s.test ? 'test' : 'real'} onChange={(e) => s.setTest(e.target.value === 'test')}>
            <option value="real">Reais</option>
            <option value="test">De teste</option>
          </select>
        </div>
        <div className="flex flex-wrap gap-2 sm:ml-auto">{children}</div>
      </div>
      {!s.filter && <p role="status" className="card p-5 text-sm text-ink-2">Escolha a data de início e a de fim, nesta ordem.</p>}
    </>
  );
}
