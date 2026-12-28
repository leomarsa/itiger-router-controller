import { useId, useState, type ReactNode } from 'react';
import { keepPreviousData, useMutation, useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { ArrowDown, ArrowUp, Download, Minus, RefreshCw } from 'lucide-react';
import { paymentsApi, type FinanceBucket, type FinanceFilter, type FinanceGroup, type FinanceMoney } from '../../services/api';
import type { Device } from '../../types';
import { useDateTimeFormat } from '../../hooks/useDateTimeFormat';
import { usePaging } from '../../hooks/usePaging';
import { pageOf } from '../../utils/pages';
import { LOCALE } from '../../i18n/language';
import { bucketsFor, change, dayName, FINANCE_PERIODS, spanOf, stepName, timeline, type FinancePeriod } from '../../utils/finance';
import { CSV_HEAD, paymentsCsv, saveCsv } from '../../utils/payments';
import { money } from '../../utils/plans';
import Pager from '../common/Pager';
import { errorText, Failure } from '../guestPortal/parts';
import { HoursChart, MEASURES, MoneyChart, Trend, type Measure } from './FinanceCharts';
import { STATE_LABELS } from './PaymentBadge';

const TH = 'px-4 py-2.5 text-right text-xs font-semibold text-ink-3 uppercase whitespace-nowrap';
const TD = 'px-4 py-2.5 text-sm text-ink-2 text-right tabular-nums whitespace-nowrap';
const BUCKETS: Record<FinanceBucket, string> = { day: 'Dia', week: 'Semana', month: 'Mês' };
/** The clock starts again each minute, so an open panel keeps up without asking anew at every render. */
const minute = () => new Date(Math.floor(Date.now() / 60_000) * 60_000 + 60_000);

/** What the sales brought in and what the gateway kept of it: the summary with the charts, and the history as a table. */
export default function HotspotFinance({ routers, view }: {
  routers: Device[];
  /** One screen for both, so the filters stay when the tab changes. */
  view: 'summary' | 'revenue';
}) {
  const id = useId();
  const { formatDateTime } = useDateTimeFormat();
  const [period, setPeriod] = useState<FinancePeriod>('30');
  const [custom, setCustom] = useState({ from: '', to: '' });
  const [router, setRouter] = useState<number | null>(null);
  const [test, setTest] = useState(false);
  const [wanted, setWanted] = useState<FinanceBucket | null>(null);
  const [measure, setMeasure] = useState<Measure>('gross_cents');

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
  const { data, error, isFetching, isPlaceholderData, refetch } = useQuery({
    queryKey: ['hotspot-finance', period, custom, router, test, bucket], enabled: !!filter, placeholderData: keepPreviousData, refetchInterval: 60_000,
    // What it was asked for stays with the answer: the chart must not draw one period's dates over another's numbers.
    queryFn: () => paymentsApi.finance(filter!).then((r) => ({ ...r.data, span: span!, bucket })),
  });
  const file = useMutation({
    meta: { inlineError: true },
    mutationFn: () => paymentsApi.search({ from: filter!.from, to: filter!.to, device_id: router, test, by_payment: true, all: true }).then((r) => r.data.rows),
    onSuccess: (rows) => saveCsv(paymentsCsv(rows, CSV_HEAD, (p) => STATE_LABELS[p.state], formatDateTime), 'financeiro'),
  });

  const totals = data?.totals;
  const line = data ? timeline(data.series, data.span, data.bucket) : [];
  const most = (groups: FinanceGroup[], of: Measure) => groups.reduce<FinanceGroup | null>((top, g) => (g[of] > (top?.[of] ?? 0) ? g : top), null);
  const best = line.length > 1 ? most(line, measure) : null;
  const peak = data ? most(data.hours, 'sales') : null;
  const group = steps.length > 1 && (
    <Choice label="Agrupar por" value={bucket} options={Object.fromEntries((['day', 'week', 'month'] as const).filter((b) => steps.includes(b)).map((b) => [b, BUCKETS[b]])) as Record<FinanceBucket, string>} onChange={setWanted} />
  );
  return (
    <div className="space-y-4">
      <div className="card p-4 flex flex-wrap items-end gap-3">
        <div className="w-full sm:w-48">
          <label className="label" htmlFor={`${id}-period`}>Período</label>
          <select id={`${id}-period`} className="input w-full" value={period} onChange={(e) => choose(e.target.value as FinancePeriod)}>
            {(['today', '7', '30', 'month', 'last', 'year', 'all', 'custom'] as FinancePeriod[]).map((p) => <option key={p} value={p}>{FINANCE_PERIODS[p]}</option>)}
          </select>
        </div>
        {period === 'custom' && (['from', 'to'] as const).map((side) => (
          <div key={side} className="flex-1 sm:flex-none min-w-0">
            <label className="label" htmlFor={`${id}-${side}`}>{side === 'from' ? 'De' : 'Até'}</label>
            <input id={`${id}-${side}`} type="date" className="input w-full" value={custom[side]} onChange={(e) => setCustom({ ...custom, [side]: e.target.value })} />
          </div>
        ))}
        <div className="flex-[3] min-w-0 sm:flex-none sm:w-52">
          <label className="label" htmlFor={`${id}-router`}>Roteador</label>
          <select id={`${id}-router`} className="input w-full" value={router ?? ''} onChange={(e) => setRouter(Number(e.target.value) || null)}>
            <option value="">Todos os roteadores</option>
            {routers.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
          </select>
        </div>
        <div className="flex-[2] min-w-0 sm:flex-none sm:w-36">
          <label className="label" htmlFor={`${id}-test`}>Vendas</label>
          <select id={`${id}-test`} className="input w-full" value={test ? 'test' : 'real'} onChange={(e) => setTest(e.target.value === 'test')}>
            <option value="real">Reais</option>
            <option value="test">De teste</option>
          </select>
        </div>
        <div className="flex flex-wrap gap-2 sm:ml-auto">
          <button className="btn-secondary flex items-center gap-1.5" disabled={isFetching || !filter} onClick={() => void refetch()}><RefreshCw className={clsx('w-4 h-4', isFetching && 'animate-spin')} />Atualizar</button>
          <button className="btn-secondary flex items-center gap-1.5" disabled={!filter || !totals?.sales || file.isPending} onClick={() => file.mutate()}><Download className="w-4 h-4" />Baixar planilha</button>
        </div>
      </div>

      {!filter && <p role="status" className="card p-5 text-sm text-ink-2">Escolha a data de início e a de fim, nesta ordem.</p>}
      {(file.error || error) && <div className="card p-5"><Failure>{errorText(file.error ?? error, 'Não foi possível carregar o faturamento.')}</Failure></div>}
      {filter && data && totals && (
        <div className={clsx('space-y-4 transition-opacity', isPlaceholderData && 'opacity-60')}>
          {view === 'summary' && <Numbers now={totals} before={data.previous} steps={line} />}
          {totals.no_fee > 0 && (
            <p className="text-sm text-ink-3">{totals.no_fee === 1 ? 'O gateway ainda não informou a taxa de 1 venda. O líquido muda quando ela chegar.' : `O gateway ainda não informou a taxa de ${totals.no_fee} vendas. O líquido muda quando elas chegarem.`}</p>
          )}
          {totals.sales === 0 ? (
            <div className="card p-10 text-center text-sm text-ink-3 space-y-2">
              <p>Nenhuma venda paga neste período.</p>
              {totals.others > 0 && (
                <button className="text-blue-600 dark:text-blue-400 hover:underline" onClick={() => setTest(!test)}>
                  {test ? `Ver as vendas com dinheiro de verdade (${totals.others})` : `Ver as vendas de teste (${totals.others})`}
                </button>
              )}
            </div>
          ) : view === 'revenue' ? (
            <History list={JSON.stringify([period, custom, router, test, bucket])} steps={line} bucket={data.bucket} totals={totals} group={group} />
          ) : (
            <>
              <section className="card p-4" aria-labelledby={`${id}-time`}>
                <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
                  <div>
                    <h2 id={`${id}-time`} className="text-sm font-semibold text-ink">{`${MEASURES[measure]} no período`}</h2>
                    {best && <p className="text-xs text-ink-3">{`Maior: ${stepName(best.name, data.bucket, true)}, com ${measure === 'sales' ? count(best.sales) : money(best[measure])}`}</p>}
                  </div>
                  <div className="flex flex-wrap gap-3">
                    <Choice label="O que mostrar" value={measure} options={MEASURES} onChange={setMeasure} />
                    {group}
                  </div>
                </div>
                <div className="h-72"><MoneyChart steps={line} bucket={data.bucket} measure={measure} /></div>
              </section>
              <div className="grid lg:grid-cols-2 xl:grid-cols-3 gap-4">
                <Ranking title="Por plano" groups={data.plans} total={totals.gross_cents} />
                <Ranking title="Por roteador" groups={data.places} total={totals.gross_cents} />
                <section className="card p-4 lg:col-span-2 xl:col-span-1" aria-labelledby={`${id}-hours`}>
                  <h2 id={`${id}-hours`} className="text-sm font-semibold text-ink">Vendas por horário</h2>
                  {peak && <p className="text-xs text-ink-3">{`Pico entre ${peak.name}h e ${(Number(peak.name) + 1) % 24}h`}</p>}
                  <div className="h-52 mt-3"><HoursChart hours={data.hours} /></div>
                </section>
              </div>
            </>
          )}
          <p className="text-xs text-ink-3">A venda conta no dia em que foi paga, e a devolução, no dia da venda. A taxa e as devoluções são as que o Mercado Pago informa. Taxa de saque e impostos ficam de fora.</p>
        </div>
      )}
    </div>
  );
}

const mean = (m: FinanceMoney) => (m.sales ? Math.round(m.gross_cents / m.sales) : 0);

const count = (n: number) => n.toLocaleString(LOCALE);

function Numbers({ now, before, steps }: { now: FinanceMoney; before: FinanceMoney | null; steps: FinanceGroup[] }) {
  const small: { name: string; value: string; n: number; old: number | undefined; good?: boolean }[] = [
    { name: 'Vendas', value: count(now.sales), n: now.sales, old: before?.sales, good: true },
    { name: 'Valor médio', value: money(mean(now)), n: mean(now), old: before ? mean(before) : undefined, good: true },
    // More of these is neither good nor bad news: they grow with the sales.
    { name: 'Taxas do gateway', value: money(now.fee_cents), n: now.fee_cents, old: before?.fee_cents },
    { name: 'Devoluções', value: money(now.refunded_cents), n: now.refunded_cents, old: before?.refunded_cents },
  ];
  const large = [
    { name: 'Faturamento', note: 'Tudo o que os visitantes pagaram', key: 'gross_cents' }, { name: 'Líquido', note: 'Depois das taxas e das devoluções', key: 'net_cents' },
  ] as const;
  return (
    <div>
      <dl className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {large.map(({ name, note, key }) => (
          <div key={name} className="card p-5 col-span-2 flex items-end justify-between gap-4 min-w-0">
            <div className="min-w-0">
              <dt className="text-sm text-ink-3">{name}</dt>
              <dd className="mt-1 text-2xl sm:text-3xl font-semibold tracking-tight text-ink break-words">{money(now[key])}</dd>
              <dd className="mt-1.5 flex flex-wrap items-center gap-x-2 text-xs text-ink-3">{before && <Delta percent={change(now[key], before[key])} same={now[key] === before[key]} good />}<span>{note}</span></dd>
            </div>
            {steps.length > 2 && now.sales > 0 && <dd className="w-20 sm:w-40 lg:w-24 xl:w-40 h-14 shrink-0" aria-hidden><Trend steps={steps} measure={key} /></dd>}
          </div>
        ))}
        {small.map((t) => (
          <div key={t.name} className="card p-4 min-w-0">
            <dt className="text-sm text-ink-3">{t.name}</dt>
            <dd className="mt-1 text-xl font-semibold text-ink break-words">{t.value}</dd>
            {before && <dd className="mt-1 text-xs"><Delta percent={change(t.n, t.old)} same={t.n === t.old} good={!!t.good} /></dd>}
          </div>
        ))}
      </dl>
      {before && <p className="mt-2 text-xs text-ink-3">Comparado com o período anterior, até o mesmo ponto.</p>}
    </div>
  );
}

function Delta({ percent, same, good }: { percent: number | null; same: boolean; good: boolean }) {
  if (percent === null && !same) return <span className="text-ink-3">Sem comparação</span>;
  const p = percent ?? 0;
  const Icon = p > 0 ? ArrowUp : p < 0 ? ArrowDown : Minus;
  return (
    <span className={clsx('inline-flex items-center gap-1 font-medium', !good || p === 0 ? 'text-ink-3' : p > 0 ? 'text-green-700 dark:text-green-400' : 'text-red-700 dark:text-red-400')}>
      <Icon className="w-3.5 h-3.5" aria-hidden /><span className="sr-only">{p > 0 ? 'Subiu' : p < 0 ? 'Caiu' : 'Igual'}</span>{`${Math.abs(p)}%`}
    </span>
  );
}

function Choice<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: Record<T, string>; onChange: (v: T) => void }) {
  return (
    <div role="group" aria-label={label} className="flex gap-1 rounded-lg border border-line p-0.5">
      {(Object.keys(options) as T[]).map((o) => (
        <button key={o} aria-pressed={o === value} onClick={() => onChange(o)}
          className={clsx('px-2.5 py-1 rounded-md text-xs font-medium', o === value ? 'bg-surface-3 text-ink' : 'text-ink-3 hover:text-ink')}>{options[o]}</button>
      ))}
    </div>
  );
}

const TOP = 6;

/** The biggest first, each with its part of the whole; the small ones together at the end. */
function Ranking({ title, groups, total }: { title: string; groups: FinanceGroup[]; total: number }) {
  const rest = groups.length > TOP ? groups.slice(TOP - 1) : [];
  const shown = (rest.length > 0 ? groups.slice(0, TOP - 1) : groups).map((g) => ({ name: g.name, cents: g.gross_cents, sales: g.sales, other: false }));
  if (rest.length > 0) shown.push({ name: `Outros (${rest.length})`, cents: rest.reduce((n, g) => n + g.gross_cents, 0), sales: rest.reduce((n, g) => n + g.sales, 0), other: true });
  const top = Math.max(...shown.map((g) => g.cents), 1);
  return (
    <section className="card p-4">
      <h2 className="text-sm font-semibold text-ink mb-3">{title}</h2>
      <ul className="space-y-3">
        {shown.map((g) => (
          <li key={g.name}>
            <div className="flex items-baseline justify-between gap-3 text-sm"><span className="min-w-0 break-words text-ink-2">{g.name}</span><span className="font-medium text-ink tabular-nums whitespace-nowrap">{money(g.cents)}</span></div>
            <div className="mt-1 h-2" aria-hidden><div className="h-full rounded-r" style={{ width: `${Math.max((g.cents / top) * 100, 1)}%`, background: g.other ? 'var(--ink-4)' : 'var(--accent)' }} /></div>
            <p className="mt-1 text-xs text-ink-3">{g.sales === 1 ? `1 venda · ${Math.round((g.cents / (total || 1)) * 100)}%` : `${count(g.sales)} vendas · ${Math.round((g.cents / (total || 1)) * 100)}%`}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** The same numbers as the chart, newest first. */
function History({ list, steps, bucket, totals, group }: {
  /** What was chosen above: another choice starts at the first page. */
  list: string;
  steps: FinanceGroup[]; bucket: FinanceBucket; totals: FinanceMoney; group: ReactNode;
}) {
  const sold = steps.filter((g) => g.sales > 0).reverse();
  const { page, size, ...turn } = usePaging(list);
  const view = pageOf(sold, page, size);
  const cells = (g: FinanceMoney) => [count(g.sales), money(g.gross_cents), money(g.fee_cents), money(g.refunded_cents), money(g.net_cents)];
  return (
    <section className="card overflow-hidden">
      <div className="p-4 flex flex-wrap items-center justify-between gap-3"><h2 className="text-sm font-semibold text-ink">Histórico de faturamento</h2>{group}</div>
      <div className="relative overflow-x-auto max-md:hidden border-t border-line">
        <table className="w-full">
          <thead className="bg-surface-2"><tr><th className={clsx(TH, '!text-left')}>{BUCKETS[bucket]}</th>{['Vendas', 'Faturamento', 'Taxas', 'Devoluções', 'Líquido'].map((h) => <th key={h} className={TH}>{h}</th>)}</tr></thead>
          <tbody className="divide-y divide-line-soft">
            {view.rows.map((g) => <tr key={g.name}><th scope="row" className={clsx(TD, '!text-left font-normal')}>{stepName(g.name, bucket, true)}</th>{cells(g).map((c, i) => <td key={i} className={TD}>{c}</td>)}</tr>)}
          </tbody>
          <tfoot className="border-t border-line"><tr><th scope="row" className={clsx(TD, '!text-left font-semibold')}>Total</th>{cells(totals).map((c, i) => <td key={i} className={clsx(TD, 'font-semibold !text-ink')}>{c}</td>)}</tr></tfoot>
        </table>
      </div>
      <ul className="md:hidden border-t border-line divide-y divide-line-soft">
        {view.rows.map((g) => (
          <li key={g.name} className="p-4 text-sm text-ink-2">
            <div className="flex justify-between gap-3 font-medium text-ink"><span>{stepName(g.name, bucket, true)}</span><span className="tabular-nums">{money(g.gross_cents)}</span></div>
            <p className="mt-1 text-xs text-ink-3">{`Vendas: ${g.sales} · Taxas: ${money(g.fee_cents)} · Devoluções: ${money(g.refunded_cents)} · Líquido: ${money(g.net_cents)}`}</p>
          </li>
        ))}
        <li className="p-4 text-sm flex justify-between gap-3 font-semibold text-ink"><span>Total</span><span className="tabular-nums">{money(totals.gross_cents)}</span></li>
      </ul>
      <Pager {...turn} view={view} total={sold.length} size={size} label="Páginas do histórico de faturamento" />
    </section>
  );
}
