import { query } from '../config/database';
import { alertService } from './AlertService';
import { latestResources, latestTemperatures, type LatestResources } from './latestMetrics';

/**
 * The high_cpu and high_memory rules. They could be turned on but nothing
 * checked them. One busy reading is normal on a router (an export, a backup),
 * so the level has to hold for SUSTAINED_MIN before it alerts.
 */
export const SUSTAINED_MIN = 5;
const DEFAULT_PERCENT = 90;
/** A reading older than this says nothing about now. */
const FRESH_MS = 5 * 60_000;

type Kind = 'high_cpu' | 'high_memory';

/** When each device went over, by "kind:device", with the lowest level seen since. */
const over = new Map<string, { since: number; low: number }>();

export function percentOf(kind: Kind, r: LatestResources): number | null {
  if (kind === 'high_cpu') return r.cpu;
  return r.memTotal > 0 ? (r.memUsed / r.memTotal) * 100 : null;
}

export async function checkResources(now = Date.now()): Promise<void> {
  const kinds: Kind[] = ['high_cpu', 'high_memory'];
  const rules = await Promise.all(kinds.map((k) => alertService.getRule(k)));
  if (!rules.some((r) => r?.enabled)) { over.clear(); return; }
  const [latest, devices] = await Promise.all([
    latestResources({ strict: true }),
    query<{ id: number; name: string }>(`SELECT id, name FROM devices WHERE status = 'online'`),
  ]);
  const seen = new Set<string>();
  for (const [i, kind] of kinds.entries()) {
    const rule = rules.at(i);
    if (!rule?.enabled) continue;
    const limit = rule.threshold && rule.threshold > 0 ? rule.threshold : DEFAULT_PERCENT;
    for (const d of devices) {
      const r = latest.get(String(d.id));
      if (!r?.time || now - Date.parse(r.time) > FRESH_MS) continue;
      const value = percentOf(kind, r);
      if (value === null || value < limit) continue;
      const key = `${kind}:${d.id}`;
      seen.add(key);
      const was = over.get(key);
      const state = { since: was?.since ?? now, low: Math.min(was?.low ?? value, value) };
      over.set(key, state);
      const minutes = Math.floor((now - state.since) / 60_000);
      if (minutes < SUSTAINED_MIN) continue;
      const name = d.name.trim();
      await alertService.dispatch(
        kind,
        `${name} ${kind === 'high_cpu' ? 'CPU' : 'memory'} has been at ${Math.floor(state.low)}% or more for ${minutes} minutes (alert at ${limit}%).`,
        { deviceId: d.id, deviceName: name });
    }
  }
  for (const key of over.keys()) if (!seen.has(key)) over.delete(key);
}

export const DEFAULT_TEMPERATURE_C = 50;

/**
 * The high_temperature rule. A temperature moves slowly and is read every few
 * minutes, so one reading at the limit is enough; the cooldown spaces the rest.
 */
export async function checkTemperatures(): Promise<void> {
  const rule = await alertService.getRule('high_temperature');
  if (!rule?.enabled) return;
  const limit = rule.threshold && rule.threshold > 0 ? rule.threshold : DEFAULT_TEMPERATURE_C;
  const [latest, devices] = await Promise.all([
    latestTemperatures(),
    query<{ id: number; name: string }>(`SELECT id, name FROM devices WHERE status = 'online'`),
  ]);
  for (const d of devices) {
    const t = latest.get(String(d.id));
    if (!t || t.value < limit) continue;
    const name = d.name.trim();
    await alertService.dispatch('high_temperature', `${name} temperature is ${Math.floor(t.value)} °C (alert at ${limit} °C).`,
      { deviceId: d.id, deviceName: name });
  }
}
