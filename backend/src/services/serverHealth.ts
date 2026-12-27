import { readdir, readFile, statfs } from 'fs/promises';
import { join } from 'path';
import { DEFAULT_TEMP_LIMIT_C } from '../utils/deviceHealth';

/**
 * Health of the machine the panel is installed on. The kernel shows a container
 * the host's own /proc/stat, /proc/meminfo and temperature sensors, and the
 * container's root sits on the host's Docker disk, so nothing is mounted or
 * installed for this.
 */
export interface ServerHealth {
  /** Null until the first reading. */
  read_at: string | null;
  cpu: number | null;
  memory_used: number | null;
  memory_total: number | null;
  /** As df counts it: the total leaves out what the filesystem keeps for root. */
  disk_used: number | null;
  disk_total: number | null;
  boot_at: string | null;
  temperatures: { sensor: string; value: number }[];
  temperature_limit: number;
  /** False when the machine has no temperature sensor, as most virtual machines. */
  has_sensor: boolean | null;
}

const SAMPLE_MS = 15_000;

export interface CpuTimes { busy: number; total: number }

/** The first line of /proc/stat. Waiting for the disk is idle time. */
export function parseCpuTimes(stat: string): CpuTimes | null {
  const line = /^cpu +(.+)$/m.exec(stat);
  // user nice system idle iowait irq softirq steal; the guest times after them are already in user.
  const n = line ? line[1]!.trim().split(/ +/).slice(0, 8).map(Number) : [];
  if (n.length < 4 || n.some((v) => !Number.isFinite(v))) return null;
  const total = n.reduce((a, b) => a + b, 0);
  return { busy: total - n[3]! - (n[4] ?? 0), total };
}

export function cpuPercent(before: CpuTimes, after: CpuTimes): number | null {
  const total = after.total - before.total;
  if (total <= 0) return null;
  return Math.min(100, Math.max(0, ((after.busy - before.busy) / total) * 100));
}

/** In bytes. Cache the kernel can give back is not in use. */
export function parseMemory(meminfo: string): { used: number; total: number } | null {
  const kb = (name: string) => Number(new RegExp(`^${name}: +(\\d+) kB`, 'm').exec(meminfo)?.[1] ?? NaN);
  const total = kb('MemTotal') * 1024;
  const available = kb('MemAvailable') * 1024;
  return total > 0 && Number.isFinite(available) ? { used: total - available, total } : null;
}

const CPU_SENSOR = /^(coretemp|k10temp|zenpower|x86_pkg_temp|soc_dts\d*|.*(cpu|soc).*)$/i;
const BOARD_SENSOR = /^acpitz/i;

const text = (path: string) => readFile(path, 'utf8').then((s) => s.trim());
const list = (path: string) => readdir(path).catch(() => [] as string[]);

/** The hottest processor reading and the hottest board reading, named as RouterOS names them. */
export async function readTemperatures(sys = '/sys'): Promise<ServerHealth['temperatures']> {
  const found: { name: string; file: string }[] = [];
  const hwmon = join(sys, 'class/hwmon');
  for (const chip of await list(hwmon)) {
    const name = await text(join(hwmon, chip, 'name')).catch(() => '');
    for (const f of await list(join(hwmon, chip))) if (/^temp\d+_input$/.test(f)) found.push({ name, file: join(hwmon, chip, f) });
  }
  const zones = join(sys, 'class/thermal');
  for (const zone of await list(zones)) {
    if (/^thermal_zone\d+$/.test(zone)) found.push({ name: await text(join(zones, zone, 'type')).catch(() => ''), file: join(zones, zone, 'temp') });
  }
  const hottest = new Map<string, number>();
  for (const { name, file } of found) {
    const sensor = CPU_SENSOR.test(name) ? 'cpu_temperature' : BOARD_SENSOR.test(name) ? 'board_temperature' : null;
    if (!sensor) continue;
    const value = Number(await text(file).catch(() => NaN)) / 1000;
    // A sensor that isn't wired up answers 0 or something absurd.
    if (value > 0 && value < 150) hottest.set(sensor, Math.max(value, hottest.get(sensor) ?? 0));
  }
  return [...hottest].map(([sensor, value]) => ({ sensor, value }));
}

const EMPTY: ServerHealth = {
  read_at: null, cpu: null, memory_used: null, memory_total: null, disk_used: null, disk_total: null, boot_at: null,
  temperatures: [], temperature_limit: DEFAULT_TEMP_LIMIT_C, has_sensor: null,
};
let current = EMPTY;
let lastTimes: CpuTimes | null = null;
let timer: NodeJS.Timeout | null = null;

export const serverHealthNow = (): ServerHealth => current;

async function sample(): Promise<void> {
  const [stat, meminfo, uptime, disk, temperatures] = await Promise.all([
    text('/proc/stat').catch(() => ''), text('/proc/meminfo').catch(() => ''), text('/proc/uptime').catch(() => ''),
    statfs('/').catch(() => null), readTemperatures(),
  ]);
  const times = parseCpuTimes(stat);
  const cpu = times && lastTimes ? cpuPercent(lastTimes, times) : null;
  lastTimes = times;
  const memory = parseMemory(meminfo);
  const up = parseFloat(uptime);
  const diskUsed = disk ? (disk.blocks - disk.bfree) * disk.bsize : null;
  current = {
    ...EMPTY, read_at: new Date().toISOString(), cpu, memory_used: memory?.used ?? null, memory_total: memory?.total ?? null,
    disk_used: diskUsed, disk_total: disk ? diskUsed! + disk.bavail * disk.bsize : null,
    boot_at: Number.isFinite(up) ? new Date(Date.now() - up * 1000).toISOString() : null,
    temperatures, has_sensor: temperatures.length > 0,
  };
}

export function startServerHealth(): void {
  if (timer) return;
  const run = () => void sample().catch((e) => console.warn('[server-health]', (e as Error).message));
  run();
  // The CPU load is the work between two readings, so the second comes soon.
  setTimeout(run, 2_000).unref();
  timer = setInterval(run, SAMPLE_MS);
  timer.unref();
}

export function stopServerHealth(): void {
  if (timer) clearInterval(timer);
  timer = null;
}
