import { Area, AreaChart, CartesianGrid, ReferenceArea, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { chartTooltip } from '../common/chartTooltip';
import { useDateTimeFormat } from '../../hooks/useDateTimeFormat';
import { LOCALE } from '../../i18n/language';
import { SIDE_COLORS, SIDE_NAMES, type ChartRow } from '../../utils/ptp';

const AXIS = { fontSize: 11, fill: 'var(--ink-3)' };

/**
 * A value of each end over time: signal in dBm or rate in Mbps. The charts of
 * a link share the cursor (`syncId`) and mark when it was down.
 */
export default function PtpChart({ rows, down, format, ticks, syncId }: {
  rows: ChartRow[]; down: { from: number; to: number }[]; format: (n: number) => string; syncId: string; ticks?: number[];
}) {
  const { formatTime, formatDateTime } = useDateTimeFormat();
  const sides = (['ap', 'station'] as const).filter((side) => rows.some((r) => r[side] !== null));
  if (!sides.length) return <div className="h-full flex items-center justify-center text-sm text-ink-3">Ainda não há leituras neste período.</div>;
  const days = rows[rows.length - 1]!.t - rows[0]!.t > 26 * 3_600_000;
  const tick = (t: number) => (days ? new Date(t).toLocaleDateString(LOCALE, { day: '2-digit', month: '2-digit' }) : formatTime(t));
  return (
    <ResponsiveContainer width="100%" height="100%">
      <AreaChart data={rows} syncId={syncId} syncMethod="value" margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
        <defs>
          {sides.map((side) => (
            <linearGradient key={side} id={`${syncId}-${side}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor={SIDE_COLORS[side]} stopOpacity={0.18} /><stop offset="1" stopColor={SIDE_COLORS[side]} stopOpacity={0} />
            </linearGradient>
          ))}
        </defs>
        <CartesianGrid vertical={false} stroke="var(--line-soft)" />
        <XAxis dataKey="t" type="number" domain={['dataMin', 'dataMax']} tickFormatter={tick} tick={AXIS} tickLine={false} axisLine={false} minTickGap={48} />
        <YAxis width={66} allowDecimals={false} ticks={ticks} domain={ticks?.length ? [ticks[0]!, ticks[ticks.length - 1]!] : ['auto', 'auto']} tick={AXIS} tickLine={false} axisLine={false} tickFormatter={(v: number) => format(v).replace(' ', '\u00a0')} />
        {down.map((d) => <ReferenceArea key={d.from} x1={d.from} x2={d.to} fill="var(--bad)" fillOpacity={0.14} stroke="var(--bad)" strokeOpacity={0.3} />)}
        <Tooltip {...chartTooltip} separator=": " cursor={{ stroke: 'var(--ink-4)', strokeWidth: 1 }} labelFormatter={(t) => formatDateTime(Number(t))}
          itemStyle={{ color: 'var(--ink)' }} formatter={(v, name) => [format(Number(v)), name]} />
        {sides.map((side) => (
          <Area key={side} name={SIDE_NAMES[side]} dataKey={side} baseValue="dataMin" stroke={SIDE_COLORS[side]} strokeWidth={2} fill={`url(#${syncId}-${side})`} dot={false}
            activeDot={{ r: 5, fill: SIDE_COLORS[side], stroke: 'var(--surface)', strokeWidth: 2 }} isAnimationActive={false} />
        ))}
      </AreaChart>
    </ResponsiveContainer>
  );
}
