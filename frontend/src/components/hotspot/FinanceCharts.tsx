import { Area, AreaChart, Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { ChargeStep, FinanceBucket, FinanceGroup } from '../../services/api';
import { LOCALE } from '../../i18n/language';
import { NOTHING, stepName } from '../../utils/finance';
import { money } from '../../utils/plans';
import { chartTooltip } from '../common/chartTooltip';

export type Measure = 'gross_cents' | 'net_cents' | 'sales';
export const MEASURES: Record<Measure, string> = { gross_cents: 'Faturamento', net_cents: 'Líquido', sales: 'Vendas' };

const AXIS = { fontSize: 11, fill: 'var(--ink-3)' };
const HOVER = { fill: 'var(--ink-3)', fillOpacity: 0.1 };
/** "R$ 1,2 mil" from ten thousand up, or the axis would take half a phone. */
const reais = (cents: number) => (cents / 100).toLocaleString(LOCALE, { style: 'currency', currency: 'BRL', ...(Math.abs(cents) >= 1_000_000 ? { notation: 'compact', maximumFractionDigits: 1 } : { maximumFractionDigits: cents % 100 ? 2 : 0 }) }).replace(/ /g, '\u00a0');

/** All of a step's numbers, whichever one is drawn. */
function Details({ active, payload, title }: { active?: boolean; payload?: readonly { payload?: FinanceGroup }[]; title: (g: FinanceGroup) => string }) {
  const g = active ? payload?.[0]?.payload : undefined;
  if (!g) return null;
  return <Numbers title={title(g)} rows={[['Faturamento', money(g.gross_cents)], ['Taxas', money(g.fee_cents)], ['Devoluções', money(g.refunded_cents)], ['Líquido', money(g.net_cents)], ['Vendas', String(g.sales)]]} />;
}

const Numbers = ({ title, rows }: { title: string; rows: [string, string][] }) => (
  <div className="px-3 py-2" style={chartTooltip.contentStyle}>
    <p style={chartTooltip.labelStyle}>{title}</p>
    <dl>{rows.map(([name, value]) => <div key={name} className="flex justify-between gap-6"><dt className="text-ink-3">{name}</dt><dd className="font-medium text-ink tabular-nums">{value}</dd></div>)}</dl>
  </div>
);

export function MoneyChart({ steps, bucket, measure }: { steps: FinanceGroup[]; bucket: FinanceBucket; measure: Measure }) {
  return (
    <ResponsiveContainer width="100%" height="100%">
      <BarChart data={steps} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
        <CartesianGrid vertical={false} stroke="var(--line-soft)" />
        <XAxis dataKey="name" tickFormatter={(n: string) => stepName(n, bucket)} tick={AXIS} tickLine={false} axisLine={{ stroke: 'var(--line)' }} minTickGap={16} />
        <YAxis width={measure === 'sales' ? 36 : 72} tick={AXIS} tickLine={false} axisLine={false} allowDecimals={measure !== 'sales'} tickFormatter={measure === 'sales' ? String : reais} />
        <Tooltip cursor={HOVER} content={(p) => <Details active={p.active} payload={p.payload as never} title={(g) => stepName(g.name, bucket, true)} />} />
        <Bar dataKey={measure} fill="var(--accent)" maxBarSize={24} radius={[4, 4, 0, 0]} isAnimationActive={false} />
      </BarChart>
    </ResponsiveContainer>
  );
}

/** Charges made in each step: the paid ones, and on top of them those nobody paid. */
export function ChargesChart({ steps, bucket }: { steps: ChargeStep[]; bucket: FinanceBucket }) {
  return (
    <ResponsiveContainer width="100%" height="100%">
      <BarChart data={steps} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
        <CartesianGrid vertical={false} stroke="var(--line-soft)" />
        <XAxis dataKey="name" tickFormatter={(n: string) => stepName(n, bucket)} tick={AXIS} tickLine={false} axisLine={{ stroke: 'var(--line)' }} minTickGap={16} />
        <YAxis width={32} tick={AXIS} tickLine={false} axisLine={false} allowDecimals={false} />
        <Tooltip cursor={HOVER} content={(p) => {
          const c = (p.active ? p.payload?.[0]?.payload : undefined) as ChargeStep | undefined;
          return c ? <Numbers title={stepName(c.name, bucket, true)} rows={[['Pagas', String(c.paid)], ['Não pagas', String(c.unpaid)], ['Valor pago', money(c.paid_cents)]]} /> : null;
        }} />
        <Bar dataKey="paid" stackId="c" fill="var(--good)" stroke="var(--surface)" strokeWidth={1} maxBarSize={24} radius={2} isAnimationActive={false} />
        <Bar dataKey="unpaid" stackId="c" fill="var(--ink-4)" stroke="var(--surface)" strokeWidth={1} maxBarSize={24} radius={[4, 4, 0, 0]} isAnimationActive={false} />
      </BarChart>
    </ResponsiveContainer>
  );
}

/** The shape of the period beside its total; the chart below has the numbers. */
export const Trend = ({ steps, measure }: { steps: FinanceGroup[]; measure: Measure }) => (
  <ResponsiveContainer width="100%" height="100%">
    <AreaChart data={steps} margin={{ top: 4, right: 0, bottom: 2, left: 0 }} accessibilityLayer={false}>
      <Area type="monotone" dataKey={measure} stroke="var(--accent)" strokeWidth={2} fill="var(--accent)" fillOpacity={0.1} dot={false} activeDot={false} isAnimationActive={false} />
    </AreaChart>
  </ResponsiveContainer>
);

/** When people buy: the sales of the whole period, by hour of the day. */
export function HoursChart({ hours }: { hours: FinanceGroup[] }) {
  const data = Array.from({ length: 24 }, (_, h) => hours.find((g) => g.name === String(h)) ?? { name: String(h), ...NOTHING });
  return (
    <ResponsiveContainer width="100%" height="100%">
      <BarChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
        <CartesianGrid vertical={false} stroke="var(--line-soft)" />
        <XAxis dataKey="name" tickFormatter={(h: string) => `${h}h`} ticks={['0', '6', '12', '18', '23']} interval={0} tick={AXIS} tickLine={false} axisLine={{ stroke: 'var(--line)' }} />
        <YAxis width={32} tick={AXIS} tickLine={false} axisLine={false} allowDecimals={false} />
        <Tooltip cursor={HOVER} content={(p) => <Details active={p.active} payload={p.payload as never} title={(g) => `${g.name}h às ${(Number(g.name) + 1) % 24}h`} />} />
        <Bar dataKey="sales" fill="var(--accent)" maxBarSize={16} radius={[4, 4, 0, 0]} isAnimationActive={false} />
      </BarChart>
    </ResponsiveContainer>
  );
}
