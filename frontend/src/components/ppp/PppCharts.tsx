import { useMemo } from 'react';
import { Area, AreaChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { chartTooltip, inDeclaredOrder } from '../common/chartTooltip';
import { useDateTimeFormat } from '../../hooks/useDateTimeFormat';
import { bitRate } from '../../utils/ppp';
import { LOCALE } from '../../i18n/language';

const AXIS = { fontSize: 11, fill: 'var(--ink-3)' };

function useTimeAxis(times: number[]) {
  const { formatTime, formatDateTime } = useDateTimeFormat();
  const days = times.length > 1 && times[times.length - 1]! - times[0]! > 26 * 3_600_000;
  return {
    tick: (t: number) => (days ? new Date(t).toLocaleDateString(LOCALE, { day: '2-digit', month: '2-digit' }) : formatTime(t)),
    label: (t: unknown) => formatDateTime(Number(t)),
  };
}

const Empty = () => <div className="h-full flex items-center justify-center text-sm text-ink-3">Ainda não há leituras neste período.</div>;

export function OnlineChart({ points }: { points: { time: string; online: number }[] }) {
  const data = useMemo(() => points.map((p) => ({ t: new Date(p.time).getTime(), online: p.online })), [points]);
  const axis = useTimeAxis(data.map((d) => d.t));
  if (!data.length) return <Empty />;
  return (
    <ResponsiveContainer width="100%" height="100%">
      <AreaChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
        <CartesianGrid vertical={false} stroke="var(--line-soft)" />
        <XAxis dataKey="t" type="number" domain={['dataMin', 'dataMax']} tickFormatter={axis.tick} tick={AXIS} tickLine={false} axisLine={false} minTickGap={48} />
        <YAxis allowDecimals={false} width={36} tick={AXIS} tickLine={false} axisLine={false} />
        <Tooltip {...chartTooltip} labelFormatter={axis.label} formatter={(v) => [String(v), 'Conectados']} />
        <Area dataKey="online" stroke="var(--ppp-down)" strokeWidth={2} fill="var(--ppp-down)" fillOpacity={0.12} isAnimationActive={false} />
      </AreaChart>
    </ResponsiveContainer>
  );
}

/** Recharts breaks an axis label at its spaces, so "800 Mbps" would take two lines. */
const speedTick = (bps: number) => bitRate(bps).replace(' ', '\u00a0');

const DOWN = 'Download';
const UP = 'Upload';

/** Bits a second, seen from the client: download is what the router sends it. */
export function TrafficChart({ points }: { points: { time: string; download: number | null; upload: number | null }[] }) {
  const data = useMemo(() => points.map((p) => ({ t: new Date(p.time).getTime(), download: p.download, upload: p.upload })), [points]);
  const axis = useTimeAxis(data.map((d) => d.t));
  if (!data.some((d) => d.download !== null)) return <Empty />;
  return (
    <ResponsiveContainer width="100%" height="100%">
      <LineChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
        <CartesianGrid vertical={false} stroke="var(--line-soft)" />
        <XAxis dataKey="t" type="number" domain={['dataMin', 'dataMax']} tickFormatter={axis.tick} tick={AXIS} tickLine={false} axisLine={false} minTickGap={48} />
        <YAxis width={70} tick={AXIS} tickLine={false} axisLine={false} tickFormatter={speedTick} />
        <Tooltip {...chartTooltip} labelFormatter={axis.label} itemStyle={{ color: 'var(--ink)' }} formatter={(v, name) => [bitRate(Number(v)), name]} />
        <Legend itemSorter={inDeclaredOrder([DOWN, UP])} iconType="plainline" wrapperStyle={{ fontSize: 12 }}
          formatter={(v) => <span className="text-ink-2">{v}</span>} />
        <Line name={DOWN} dataKey="download" stroke="var(--ppp-down)" strokeWidth={2} dot={false} isAnimationActive={false} />
        <Line name={UP} dataKey="upload" stroke="var(--ppp-up)" strokeWidth={2} dot={false} isAnimationActive={false} />
      </LineChart>
    </ResponsiveContainer>
  );
}
