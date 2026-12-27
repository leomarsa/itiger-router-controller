import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, HardDrive } from 'lucide-react';
import { systemApi } from '../services/api';
import { secondsSince, volume } from '../utils/ppp';
import ResourceCards, { ResourceCard } from './common/ResourceCards';
import TemperatureCard from './common/TemperatureCard';

const DISK_FULL = 90;
const NO_SENSOR = 'Este servidor não informa';

/** How the machine the panel is installed on is doing now. */
export default function ServerHealth() {
  const { data: h, isError } = useQuery({ queryKey: ['server-health'], queryFn: () => systemApi.server().then((r) => r.data), refetchInterval: 15_000 });
  const disk = h?.disk_total ? Math.round((h.disk_used! / h.disk_total) * 100) : null;
  return (
    <section aria-label="Saúde do servidor" className="space-y-2">
      <h2 className="text-[13px] font-semibold text-ink">
        Saúde do servidor <span className="ml-1 text-xs font-normal text-ink-3">máquina onde o iTiger está instalado</span>
      </h2>
      {isError && !h ? <p className="card p-4 text-sm text-ink-3">Não foi possível ler a saúde do servidor agora.</p> : (
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
          <ResourceCards cpu={h?.cpu ?? null} memUsed={h?.memory_used ?? null} memTotal={h?.memory_total ?? null}
            uptimeSeconds={h?.boot_at ? secondsSince(h.boot_at) : null} bootAt={h?.boot_at} noVersion>
            <TemperatureCard health={h} noSensor={NO_SENSOR} />
            <ResourceCard icon={HardDrive} label="Disco" className="col-span-2 lg:col-span-1">
              <div className="flex flex-wrap items-center gap-x-2">
                <span className="text-2xl font-bold text-gray-900 dark:text-white">{disk === null ? '—' : `${disk}%`}</span>
                {disk !== null && disk >= DISK_FULL && (
                  <span className="inline-flex items-center gap-1 text-xs font-medium" style={{ color: 'var(--bad)' }}>
                    <AlertTriangle className="w-3 h-3" aria-hidden />Quase cheio
                  </span>
                )}
              </div>
              {disk !== null && <div className="text-xs text-gray-400 dark:text-slate-500 mt-1">{volume(h!.disk_total! - h!.disk_used!)} livres</div>}
            </ResourceCard>
          </ResourceCards>
        </div>
      )}
    </section>
  );
}
