import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { metricsApi, type PppRange } from '../../services/api';
import { temperatureSeries } from '../../utils/ppp';
import { CpuChart, MemoryChart, TemperatureChart } from '../ppp/PppCharts';

function Chart({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  return (
    <section className="card p-4 min-w-0">
      <h2 className="text-sm font-semibold text-ink mb-2">{title}{note && <span className="ml-2 text-xs font-normal text-ink-3">{note}</span>}</h2>
      <div className="h-48">{children}</div>
    </section>
  );
}

const Note = ({ children }: { children: ReactNode }) => <div className="h-full flex items-center justify-center text-center text-sm text-ink-3">{children}</div>;

/** A device's CPU, memory and temperature over the chosen period. */
export default function HealthCharts({ deviceId, range }: { deviceId: number; range: PppRange }) {
  const { data, isError } = useQuery({
    queryKey: ['device-vitals', deviceId, range], queryFn: () => metricsApi.deviceVitals(deviceId, range).then((r) => r.data), refetchInterval: 60_000,
  });
  if (isError && !data) return <p className="card p-4 text-sm text-ink-3">Não foi possível ler o histórico de CPU, memória e temperatura.</p>;

  const heat = data ? temperatureSeries(data.temperatures) : null;
  return (
    <div className="grid lg:grid-cols-3 gap-4">
      <Chart title="Uso de CPU">{data && <CpuChart points={data.resources} />}</Chart>
      <Chart title="Memória">{data && <MemoryChart points={data.resources} />}</Chart>
      <Chart title="Temperatura" note={heat?.sensor}>
        {!data ? null : heat ? <TemperatureChart points={heat.points} />
          : <Note>{data.has_sensor === false ? 'Este modelo não informa' : 'Ainda não há leituras neste período.'}</Note>}
      </Chart>
    </div>
  );
}
