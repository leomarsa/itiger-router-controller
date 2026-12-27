import { useQuery } from '@tanstack/react-query';
import { pppApi } from '../../services/api';
import { secondsSince } from '../../utils/ppp';
import ResourceCards from '../common/ResourceCards';
import TemperatureCard from '../common/TemperatureCard';

/** The router's own CPU, memory, uptime, temperature and version, from what the polls stored. */
export default function RouterHealth({ deviceId }: { deviceId: number }) {
  const { data: h, isError } = useQuery({
    queryKey: ['ppp-health', deviceId], queryFn: () => pppApi.health(deviceId).then((r) => r.data), refetchInterval: 30_000,
  });
  if (isError && !h) return <p className="card p-4 text-sm text-ink-3">Não foi possível ler a saúde do roteador agora.</p>;

  const up = h?.status === 'online' ? h.boot_at : null;
  return (
    <section aria-label="Saúde do roteador" className="grid grid-cols-2 lg:grid-cols-5 gap-3">
      <ResourceCards cpu={h?.cpu ?? null} memUsed={h?.memory_used ?? null} memTotal={h?.memory_total ?? null}
        uptimeSeconds={up ? secondsSince(up) : null} bootAt={up} version={h?.ros_version} firmware={h?.firmware_version} versionClass="col-span-2 lg:col-span-1">
        <TemperatureCard health={h} noSensor="Este modelo não informa" />
      </ResourceCards>
    </section>
  );
}
