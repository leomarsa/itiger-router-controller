import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, Thermometer } from 'lucide-react';
import { pppApi } from '../../services/api';
import { heatLevel, LEVEL_NAMES, mainTemperature, secondsSince, type Level } from '../../utils/ppp';
import ResourceCards, { ResourceCard } from '../common/ResourceCards';

const COLORS: Record<Level, string | undefined> = { ok: undefined, high: 'var(--warn)', critical: 'var(--bad)' };

/** The router's own CPU, memory, uptime, temperature and version, from what the polls stored. */
export default function RouterHealth({ deviceId }: { deviceId: number }) {
  const { data: h, isError } = useQuery({
    queryKey: ['ppp-health', deviceId], queryFn: () => pppApi.health(deviceId).then((r) => r.data), refetchInterval: 30_000,
  });
  if (isError && !h) return <p className="card p-4 text-sm text-ink-3">Não foi possível ler a saúde do roteador agora.</p>;

  const heat = h ? mainTemperature(h) : null;
  const level = heat ? heatLevel(heat.value, h!.temperature_limit) : 'ok';
  const up = h?.status === 'online' ? h.boot_at : null;
  return (
    <section aria-label="Saúde do roteador" className="grid grid-cols-2 lg:grid-cols-5 gap-3">
      <ResourceCards cpu={h?.cpu ?? null} memUsed={h?.memory_used ?? null} memTotal={h?.memory_total ?? null}
        uptimeSeconds={up ? secondsSince(up) : null} bootAt={up} version={h?.ros_version} firmware={h?.firmware_version} versionClass="col-span-2 lg:col-span-1">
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
            {heat ? heat.sensors : !h ? 'Lendo…' : h.has_sensor === false ? 'Este modelo não informa' : 'Sem leitura recente'}
          </div>
        </ResourceCard>
      </ResourceCards>
    </section>
  );
}
