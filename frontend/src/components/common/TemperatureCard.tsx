import { AlertTriangle, Thermometer } from 'lucide-react';
import type { PppHealth } from '../../services/api';
import { heatLevel, LEVEL_NAMES, mainTemperature, type Level } from '../../utils/ppp';
import { ResourceCard } from './ResourceCards';

const COLORS: Record<Level, string | undefined> = { ok: undefined, high: 'var(--warn)', critical: 'var(--bad)' };

/** The temperature of a router or of the server, once its health is read. */
export default function TemperatureCard({ health: h, noSensor }: {
  health?: Pick<PppHealth, 'temperatures' | 'temperature_limit' | 'has_sensor'>; noSensor: string;
}) {
  const heat = h ? mainTemperature(h) : null;
  const level = heat ? heatLevel(heat.value, h!.temperature_limit) : 'ok';
  return (
    <ResourceCard icon={Thermometer} label="Temperatura">
      <div className="flex flex-wrap items-center gap-x-2">
        <span className="text-2xl font-bold text-gray-900 dark:text-white">{heat ? `${Math.round(heat.value)} °C` : '—'}</span>
        {level !== 'ok' && (
          <span className="inline-flex items-center gap-1 text-xs font-medium" style={{ color: COLORS[level] }}>
            <AlertTriangle className="w-3 h-3" aria-hidden />{LEVEL_NAMES[level]}
          </span>
        )}
      </div>
      <div className="text-xs text-gray-400 dark:text-slate-500 mt-1">
        {heat ? heat.sensors : !h ? 'Lendo…' : h.has_sensor === false ? noSensor : 'Sem leitura recente'}
      </div>
    </ResourceCard>
  );
}
