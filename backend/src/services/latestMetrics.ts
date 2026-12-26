import { fluxString } from '@influxdata/influxdb-client';
import { getQueryApi, bucket } from '../config/influxdb';
import { trendStart, trendSlots, type TrendPoint } from '../utils/cpuTrend';
import { SwrCache } from '../utils/swrCache';

export interface LatestResources {
  cpu: number;
  memTotal: number;
  memUsed: number;
  /** Time of the newest of the three points (ISO 8601), or null if none carried one. */
  time: string | null;
}

export interface LatestInterfaceCounters {
  rx: number;
  tx: number;
  time: string | null;
}

/** How far back "latest" looks. A device silent for longer has no current value. */
const WINDOW = '-15m';

function newer(a: string | null, b: string | null): string | null {
  if (!a) return b;
  if (!b) return a;
  return a >= b ? a : b;
}

function timeOf(o: Record<string, unknown>): string | null {
  const t = o['_time'];
  if (t instanceof Date) return t.toISOString();
  return t ? new Date(String(t)).toISOString() : null;
}

function run(flux: string, onRow: (o: Record<string, unknown>) => void): Promise<void> {
  const api = getQueryApi();
  return new Promise<void>((resolve, reject) => {
    api.queryRows(flux, {
      next(row, tableMeta) { onRow(tableMeta.toObject(row) as Record<string, unknown>); },
      error: reject,
      complete: resolve,
    });
  });
}

/**
 * Latest CPU/memory per device id, from the last 15 minutes. By default an
 * unreadable Influx gives an empty map (the insights feed relies on that); with
 * `{ strict: true }` it throws so the caller can report it.
 */
export async function latestResources(opts: { strict?: boolean } = {}): Promise<Map<string, LatestResources>> {
  const out = new Map<string, LatestResources>();
  const flux = `
    from(bucket: ${fluxString(bucket)})
      |> range(start: ${WINDOW})
      |> filter(fn: (r) => r["_measurement"] == "device_resources")
      |> filter(fn: (r) => r["_field"] == "cpu_load" or r["_field"] == "memory_total" or r["_field"] == "memory_used")
      |> group(columns: ["device_id", "_field"])
      |> last()
  `;
  try {
    await run(flux, (o) => {
      const id = String(o['device_id'] || '');
      const field = String(o['_field'] || '');
      const val = Number(o['_value']) || 0;
      const e = out.get(id) || { cpu: 0, memTotal: 0, memUsed: 0, time: null };
      if (field === 'cpu_load') e.cpu = val;
      else if (field === 'memory_total') e.memTotal = val;
      else if (field === 'memory_used') e.memUsed = val;
      e.time = newer(e.time, timeOf(o));
      out.set(id, e);
    });
  } catch (err) {
    if (opts.strict) throw err;
    /* influx unavailable → empty */
  }
  return out;
}

export interface DeviceVitals {
  /** Percent; null when nothing was read in the last 15 minutes. */
  cpu: number | null;
  memory_used: number | null;
  memory_total: number | null;
  read_at: string | null;
  /** In °C, by sensor. Read with the slow poll, so an hour back still counts. */
  temperatures: { sensor: string; value: number }[];
  /** Supply voltage, read together with the temperatures. */
  voltage: number | null;
}

/** One device's CPU, memory, temperatures and voltage now. Throws if Influx cannot be read. */
export async function deviceVitals(deviceId: number): Promise<DeviceVitals> {
  const out: DeviceVitals = { cpu: null, memory_used: null, memory_total: null, read_at: null, temperatures: [], voltage: null };
  const series = (range: string, measurement: string) => `
    from(bucket: ${fluxString(bucket)})
      |> range(start: ${range})
      |> filter(fn: (r) => r["_measurement"] == ${fluxString(measurement)} and r["device_id"] == ${fluxString(String(deviceId))})`;
  await Promise.all([
    run(`${series(WINDOW, 'device_resources')}
      |> filter(fn: (r) => r["_field"] == "cpu_load" or r["_field"] == "memory_total" or r["_field"] == "memory_used")
      |> group(columns: ["_field"])
      |> last()`, (o) => {
      const val = Number(o['_value']);
      if (!Number.isFinite(val)) return;
      if (o['_field'] === 'cpu_load') out.cpu = val;
      else if (o['_field'] === 'memory_total') out.memory_total = val;
      else if (o['_field'] === 'memory_used') out.memory_used = val;
      out.read_at = newer(out.read_at, timeOf(o));
    }),
    run(`${series('-1h', 'health_temps')}
      |> group(columns: ["_field"])
      |> last()`, (o) => {
      const val = Number(o['_value']);
      if (Number.isFinite(val)) out.temperatures.push({ sensor: String(o['_field'] ?? ''), value: val });
    }),
    run(`${series('-1h', 'health_voltage')}
      |> last()`, (o) => {
      const val = Number(o['_value']);
      if (Number.isFinite(val)) out.voltage = val;
    }),
  ]);
  return out;
}

/**
 * Each device's temperature now, by device id: the processor's when it has
 * one, else its hottest sensor, as the panel shows it. The health is read with
 * the slow poll, so it looks back further than the rest. Throws if Influx
 * cannot be read.
 */
export async function latestTemperatures(): Promise<Map<string, { sensor: string; value: number }>> {
  const out = new Map<string, { sensor: string; value: number }>();
  await run(`
    from(bucket: ${fluxString(bucket)})
      |> range(start: -20m)
      |> filter(fn: (r) => r["_measurement"] == "health_temps")
      |> group(columns: ["device_id", "_field"])
      |> last()`, (o) => {
    const id = String(o['device_id'] || '');
    const sensor = String(o['_field'] || '');
    const value = Number(o['_value']);
    if (!id || !Number.isFinite(value)) return;
    const was = out.get(id);
    if (!was || sensor === 'cpu_temperature' || (was.sensor !== 'cpu_temperature' && value > was.value)) out.set(id, { sensor, value });
  });
  return out;
}

export interface VitalsHistory {
  /** Averages of each step, with the CPU's highest reading in it: a short burst to 100% hides in an average. */
  resources: { time: string; cpu: number | null; cpu_peak: number | null; memory_used: number | null; memory_total: number | null }[];
  /** In °C, by sensor. Apart, because they are read less often. */
  temperatures: { time: string; sensors: Record<string, number> }[];
}

/** One device's CPU, memory and temperatures over the last `hours`, a point every `stepSeconds`. Throws if Influx cannot be read. */
export async function deviceVitalsHistory(deviceId: number, hours: number, stepSeconds: number): Promise<VitalsHistory> {
  const resources = new Map<string, VitalsHistory['resources'][number]>();
  const temperatures = new Map<string, VitalsHistory['temperatures'][number]>();
  // From the edge of a step, so every query cuts the same windows and their points line up.
  const stepMs = stepSeconds * 1000;
  const start = new Date(Math.floor((Date.now() - hours * 3_600_000) / stepMs) * stepMs).toISOString();
  const base = (measurement: string) => `
    from(bucket: ${fluxString(bucket)})
      |> range(start: time(v: ${fluxString(start)}))
      |> filter(fn: (r) => r["_measurement"] == ${fluxString(measurement)} and r["device_id"] == ${fluxString(String(deviceId))})`;
  // By field only, so a device renamed meanwhile stays one line.
  const windowed = (fn: 'mean' | 'max') => `
      |> group(columns: ["_field"])
      |> aggregateWindow(every: ${Math.floor(stepSeconds)}s, fn: ${fn}, createEmpty: false, timeSrc: "_start")`;
  const resource = (o: Record<string, unknown>, set: (p: VitalsHistory['resources'][number], v: number) => void) => {
    const time = timeOf(o);
    const v = Number(o['_value']);
    if (!time || !Number.isFinite(v)) return;
    const p = resources.get(time) ?? { time, cpu: null, cpu_peak: null, memory_used: null, memory_total: null };
    set(p, v);
    resources.set(time, p);
  };
  await Promise.all([
    run(`${base('device_resources')}
      |> filter(fn: (r) => r["_field"] == "cpu_load" or r["_field"] == "memory_total" or r["_field"] == "memory_used")${windowed('mean')}`, (o) => resource(o, (p, v) => {
      if (o['_field'] === 'cpu_load') p.cpu = v;
      else if (o['_field'] === 'memory_total') p.memory_total = v;
      else if (o['_field'] === 'memory_used') p.memory_used = v;
    })),
    run(`${base('device_resources')}
      |> filter(fn: (r) => r["_field"] == "cpu_load")${windowed('max')}`, (o) => resource(o, (p, v) => { p.cpu_peak = v; })),
    run(`${base('health_temps')}${windowed('mean')}`, (o) => {
      const time = timeOf(o);
      const v = Number(o['_value']);
      if (!time || !Number.isFinite(v)) return;
      const p = temperatures.get(time) ?? { time, sensors: {} };
      p.sensors[String(o['_field'] ?? '')] = v;
      temperatures.set(time, p);
    }),
  ]);
  const inOrder = <T extends { time: string }>(m: Map<string, T>) => [...m.values()].sort((a, b) => a.time.localeCompare(b.time));
  return { resources: inOrder(resources), temperatures: inOrder(temperatures) };
}

/**
 * Latest cumulative rx/tx byte counters per device and interface, one query for
 * the whole fleet. Throws if Influx cannot be read (callers decide how to report it).
 */
export async function latestInterfaceCounters(): Promise<Map<string, Map<string, LatestInterfaceCounters>>> {
  const out = new Map<string, Map<string, LatestInterfaceCounters>>();
  const flux = `
    from(bucket: ${fluxString(bucket)})
      |> range(start: ${WINDOW})
      |> filter(fn: (r) => r["_measurement"] == "interface_traffic")
      |> filter(fn: (r) => r["_field"] == "rx_bytes" or r["_field"] == "tx_bytes")
      |> group(columns: ["device_id", "interface", "_field"])
      |> last()
  `;
  await run(flux, (o) => {
    const id = String(o['device_id'] || '');
    const iface = String(o['interface'] || '');
    const field = String(o['_field'] || '');
    if (!id || !iface) return;
    const byIface = out.get(id) ?? new Map<string, LatestInterfaceCounters>();
    const e = byIface.get(iface) ?? { rx: 0, tx: 0, time: null };
    const val = Number(o['_value']) || 0;
    if (field === 'rx_bytes') e.rx = val;
    else if (field === 'tx_bytes') e.tx = val;
    e.time = newer(e.time, timeOf(o));
    byIface.set(iface, e);
    out.set(id, byIface);
  });
  return out;
}

/**
 * The 24h trend changes slowly and the dashboard asks every minute. Overlapping
 * requests share one query, and an expired trend is served while it refreshes
 * in the background, so no dashboard load waits for it (#368).
 */
const trendCache = new SwrCache<Map<string, (number | null)[]>>({ freshMs: 2 * 60_000, staleMs: 30 * 60_000 });

/**
 * Every device's CPU over the last 24 hours as 48 half-hour maxima (#368), in
 * one query for the whole fleet. Grouped by device id only, so a device renamed
 * during the day stays one line. An unreadable Influx gives an empty map.
 */
export async function cpuTrend24h(): Promise<Map<string, (number | null)[]>> {
  return trendCache.get('cpu', async () => {
    const now = Date.now();
    const points: TrendPoint[] = [];
    const flux = `
      from(bucket: ${fluxString(bucket)})
        |> range(start: time(v: ${fluxString(new Date(trendStart(now)).toISOString())}))
        |> filter(fn: (r) => r["_measurement"] == "device_resources" and r["_field"] == "cpu_load")
        |> group(columns: ["device_id"])
        |> aggregateWindow(every: 30m, fn: max, createEmpty: false, timeSrc: "_start")
    `;
    await run(flux, (o) => {
      const t = o['_time'];
      const start = t instanceof Date ? t.getTime() : Date.parse(String(t));
      points.push({ id: String(o['device_id'] || ''), start, value: Number(o['_value']) });
    });
    return trendSlots(points, now);
  }).catch(() => new Map());
}

/** The 7-day low moves slower still. */
const memLowCache = new SwrCache<Map<string, number>>({ freshMs: 15 * 60_000, staleMs: 6 * 60 * 60_000 });

/**
 * The least memory each device used in the last 7 days, in bytes (#368). A
 * device whose memory sits high all week is where its firmware keeps it; one
 * well above its own low is growing. One query for the fleet; an unreadable
 * Influx gives an empty map.
 */
export async function memoryLow7d(): Promise<Map<string, number>> {
  return memLowCache.get('mem', async () => {
    const out = new Map<string, number>();
    const flux = `
      from(bucket: ${fluxString(bucket)})
        |> range(start: -7d)
        |> filter(fn: (r) => r["_measurement"] == "device_resources" and r["_field"] == "memory_used")
        |> group(columns: ["device_id"])
        |> min()
    `;
    await run(flux, (o) => {
      const id = String(o['device_id'] || '');
      const v = Number(o['_value']);
      if (id && Number.isFinite(v)) out.set(id, v);
    });
    return out;
  }).catch(() => new Map());
}
