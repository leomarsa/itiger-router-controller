import { CircleCheck, CircleX, Clock, TimerOff, Undo2, Wallet, type LucideIcon } from 'lucide-react';
import type { Charges, PaymentOverview, PaymentState } from '../../services/api';
import { change, stepName, timeline } from '../../utils/finance';
import { chargesOf, NO_CHARGE, waitLabel } from '../../utils/payments';
import { money } from '../../utils/plans';
import { ChargesChart } from './FinanceCharts';
import { STATE_LABELS } from './PaymentBadge';
import type { SalesFilter } from './SalesFilter';
import { Breakdown, count, Delta, GroupBy, Ring, Tile } from './Widgets';

const LOOKS: [PaymentState, string, LucideIcon][] = [
  ['paid', 'var(--good)', CircleCheck], ['pending', 'var(--warn)', Clock], ['expired', 'var(--ink-4)', TimerOff], ['refunded', 'var(--accent)', Undo2], ['failed', 'var(--bad)', CircleX],
];

/** What became of the charges: how many turn into a sale, how fast, and what was left unpaid. */
export default function PaymentsOverview({ data, sales, state, onState }: {
  /** The answer with what it was asked for. */
  data: PaymentOverview & Pick<SalesFilter, 'bucket'> & { span: NonNullable<SalesFilter['span']> };
  sales: SalesFilter; state: PaymentState | ''; onState: (state: PaymentState | '') => void;
}) {
  const now = chargesOf(data);
  const before = data.previous && chargesOf(data.previous);
  const line = timeline(data.series, data.span, data.bucket, NO_CHARGE);
  const best = line.reduce<(typeof line)[number] | null>((top, s) => (s.paid + s.unpaid > (top ? top.paid + top.unpaid : 0) ? s : top), null);
  const points = before && now.rate !== null && before.rate !== null ? now.rate - before.rate : null;
  const versus = (percent: number | null, same: boolean, good: boolean, unit?: string) => before && <Delta percent={percent} same={same} good={good} unit={unit} />;
  const seconds = (c: Charges | null) => c?.wait_seconds ?? undefined;
  return (
    <>
      <div className="grid sm:grid-cols-2 xl:grid-cols-4 gap-3">
        <Tile name="Recebido" value={money(now.received)} icon={Wallet}
          note={<>{versus(change(now.received, before?.received), now.received === before?.received, true)}<span>{now.paid === 1 ? '1 cobrança paga' : `${count(now.paid)} cobranças pagas`}</span></>} />
        <Tile name="Conversão" value={now.rate === null ? 'Sem dados' : `${now.rate}%`} side={<Ring share={(now.rate ?? 0) / 100} />}
          note={<>{versus(points, points === 0, true, ' p.p.')}<span>{`${count(now.paid)} de ${count(now.closed)} cobranças`}</span></>} />
        <Tile name="Não pago" value={money(now.lost)} icon={TimerOff}
          note={<>{versus(change(now.lost, before?.lost), now.lost === before?.lost, false)}<span>{now.expired === 1 ? '1 cobrança venceu' : `${count(now.expired)} cobranças venceram`}</span></>} />
        <Tile name="Tempo até pagar" value={data.wait_seconds === null ? 'Sem dados' : waitLabel(data.wait_seconds)} icon={Clock}
          note={<>{versus(change(data.wait_seconds ?? 0, seconds(data.previous)), false, false)}<span>Metade paga antes disso</span></>} />
      </div>
      <div className="grid lg:grid-cols-3 gap-4">
        <section className="card p-4 lg:col-span-2" aria-label="Cobranças no período">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
            <div>
              <h2 className="text-sm font-semibold text-ink">Cobranças no período</h2>
              {best && line.length > 1 && <p className="text-xs text-ink-3">{`Mais movimento: ${stepName(best.name, data.bucket, true)}`}</p>}
            </div>
            <div className="flex flex-wrap items-center gap-4">
              <ul className="flex gap-4 text-xs text-ink-2">
                {([['Pagas', 'var(--good)'], ['Não pagas', 'var(--ink-4)']] as const).map(([name, color]) => <li key={name} className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm" style={{ background: color }} aria-hidden />{name}</li>)}
              </ul>
              <GroupBy steps={sales.steps} value={sales.bucket} onChange={sales.setBucket} />
            </div>
          </div>
          <div className="h-64"><ChargesChart steps={line} bucket={data.bucket} /></div>
        </section>
        <Breakdown title="Situação das cobranças" value={state} onChange={onState}
          parts={LOOKS.map(([key, color, icon]) => {
            const s = data.states.find((x) => x.name === key);
            return { key, color, icon, name: STATE_LABELS[key], count: s?.count ?? 0, note: s ? money(s.cents) : undefined };
          })} />
      </div>
    </>
  );
}
