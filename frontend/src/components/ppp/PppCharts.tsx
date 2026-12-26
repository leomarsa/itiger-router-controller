import { useMemo } from 'react';
import { Area, AreaChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { chartTooltip, inDeclaredOrder } from '../common/chartTooltip';
import { useDateTimeFormat } from '../../hooks/useDateTimeFormat';
import { bitRate, volume } from '../../utils/ppp';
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

const percent = (v: number) => `${Math.round(v)}%`;
const AVERAGE = 'Média';
const PEAK = 'Pico';

/** Each point's average, with its highest reading: a short burst hides in the average. */
export function CpuChart({ points }: { points: { time: string; cpu: number | null; cpu_peak: number | null }[] }) {
  const data = useMemo(() => points.map((p) => ({ t: new Date(p.time).getTime(), cpu: p.cpu, peak: p.cpu_peak })), [points]);
  const axis = useTimeAxis(data.map((d) => d.t));
  if (!data.some((d) => d.cpu !== null)) return <Empty />;
  return (
    <ResponsiveContainer width="100%" height="100%">
      <LineChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
        <CartesianGrid vertical={false} stroke="var(--line-soft)" />
        <XAxis dataKey="t" type="number" domain={['dataMin', 'dataMax']} tickFormatter={axis.tick} tick={AXIS} tickLine={false} axisLine={false} minTickGap={48} />
        <YAxis domain={[0, 100]} ticks={[0, 25, 50, 75, 100]} width={40} tick={AXIS} tickLine={false} axisLine={false} tickFormatter={percent} />
        <Tooltip {...chartTooltip} labelFormatter={axis.label} itemStyle={{ color: 'var(--ink)' }} formatter={(v, name) => [percent(Number(v)), name]} />
        <Legend itemSorter={inDeclaredOrder([AVERAGE, PEAK])} iconType="plainline" wrapperStyle={{ fontSize: 12 }}
          formatter={(v) => <span className="text-ink-2">{v}</span>} />
        <Line name={PEAK} dataKey="peak" stroke="var(--ppp-up)" strokeWidth={1.5} dot={false} isAnimationActive={false} />
        <Line name={AVERAGE} dataKey="cpu" stroke="var(--ppp-down)" strokeWidth={2} dot={false} isAnimationActive={false} />
      </LineChart>
    </ResponsiveContainer>
  );
}

export function MemoryChart({ points }: { points: { time: string; memory_used: number | null; memory_total: number | null }[] }) {
  const data = useMemo(() => points.flatMap((p) => (p.memory_used === null || !p.memory_total ? []
    : [{ t: new Date(p.time).getTime(), memory: (p.memory_used / p.memory_total) * 100, used: p.memory_used }])), [points]);
  const axis = useTimeAxis(data.map((d) => d.t));
  if (!data.length) return <Empty />;
  return (
    <ResponsiveContainer width="100%" height="100%">
      <AreaChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
        <CartesianGrid vertical={false} stroke="var(--line-soft)" />
        <XAxis dataKey="t" type="number" domain={['dataMin', 'dataMax']} tickFormatter={axis.tick} tick={AXIS} tickLine={false} axisLine={false} minTickGap={48} />
        <YAxis domain={[0, 100]} ticks={[0, 25, 50, 75, 100]} width={40} tick={AXIS} tickLine={false} axisLine={false} tickFormatter={percent} />
        <Tooltip {...chartTooltip} labelFormatter={axis.label} itemStyle={{ color: 'var(--ink)' }}
          formatter={(v, _name, item) => [`${percent(Number(v))} (${volume((item.payload as { used: number }).used)})`, 'Memória']} />
        <Area dataKey="memory" stroke="var(--ppp-down)" strokeWidth={2} fill="var(--ppp-down)" fillOpacity={0.12} isAnimationActive={false} />
      </AreaChart>
    </ResponsiveContainer>
  );
}

const degrees = (v: number) => `${Math.round(v)}\u00a0°C`;

/** The scale fits the readings: what matters is how much it moved, and zero is far away. */
export function TemperatureChart({ points }: { points: { time: string; value: number }[] }) {
  const data = useMemo(() => points.map((p) => ({ t: new Date(p.time).getTime(), value: p.value })), [points]);
  const axis = useTimeAxis(data.map((d) => d.t));
  return (
    <ResponsiveContainer width="100%" height="100%">
      <LineChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
        <CartesianGrid vertical={false} stroke="var(--line-soft)" />
        <XAxis dataKey="t" type="number" domain={['dataMin', 'dataMax']} tickFormatter={axis.tick} tick={AXIS} tickLine={false} axisLine={false} minTickGap={48} />
        <YAxis domain={[(min: number) => Math.floor((min - 3) / 5) * 5, (max: number) => Math.ceil((max + 3) / 5) * 5]} allowDecimals={false}
          width={44} tick={AXIS} tickLine={false} axisLine={false} tickFormatter={degrees} />
        <Tooltip {...chartTooltip} labelFormatter={axis.label} itemStyle={{ color: 'var(--ink)' }} formatter={(v) => [degrees(Number(v)), 'Temperatura']} />
        <Line dataKey="value" stroke="var(--ppp-down)" strokeWidth={2} dot={data.length < 3} isAnimationActive={false} />
      </LineChart>
    </ResponsiveContainer>
  );
}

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
