import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { chartTooltip, inDeclaredOrder } from '../common/chartTooltip';
import { useDateTimeFormat } from '../../hooks/useDateTimeFormat';
import { LOCALE } from '../../i18n/language';

const AXIS = { fontSize: 11, fill: 'var(--ink-3)' };

/** A value of each end over time: signal in dBm or rate in Mbps. */
export default function PtpChart({ rows, ap, station, format }: {
  rows: { t: number; ap: number | null; station: number | null }[]; ap: string; station: string; format: (n: number) => string;
}) {
  const { formatTime, formatDateTime } = useDateTimeFormat();
  const lines = [{ key: 'ap' as const, name: `AP: ${ap}`, color: 'var(--ppp-down)' }, { key: 'station' as const, name: `Station: ${station}`, color: 'var(--ppp-up)' }]
    .filter((l) => rows.some((r) => r[l.key] !== null));
  if (!lines.length) return <div className="h-full flex items-center justify-center text-sm text-ink-3">Ainda não há leituras neste período.</div>;
  const days = rows[rows.length - 1]!.t - rows[0]!.t > 26 * 3_600_000;
  const tick = (t: number) => (days ? new Date(t).toLocaleDateString(LOCALE, { day: '2-digit', month: '2-digit' }) : formatTime(t));
  return (
    <ResponsiveContainer width="100%" height="100%">
      <LineChart data={rows} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
        <CartesianGrid vertical={false} stroke="var(--line-soft)" />
        <XAxis dataKey="t" type="number" domain={['dataMin', 'dataMax']} tickFormatter={tick} tick={AXIS} tickLine={false} axisLine={false} minTickGap={48} />
        <YAxis width={70} domain={['auto', 'auto']} tick={AXIS} tickLine={false} axisLine={false} tickFormatter={(v: number) => format(v).replace(' ', '\u00a0')} />
        <Tooltip {...chartTooltip} labelFormatter={(t) => formatDateTime(Number(t))} itemStyle={{ color: 'var(--ink)' }} formatter={(v, name) => [format(Number(v)), name]} />
        <Legend itemSorter={inDeclaredOrder(lines.map((l) => l.name))} iconType="plainline" wrapperStyle={{ fontSize: 12 }} formatter={(v) => <span className="text-ink-2">{v}</span>} />
        {lines.map((l) => <Line key={l.key} name={l.name} dataKey={l.key} stroke={l.color} strokeWidth={2} dot={false} isAnimationActive={false} />)}
      </LineChart>
    </ResponsiveContainer>
  );
}
