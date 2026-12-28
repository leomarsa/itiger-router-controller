import { useQuery } from '@tanstack/react-query';
import { devicesApi } from '../services/api';
import type { Device } from '../types';
import { useIsFleetAdmin } from '../hooks/useCanWrite';
import HotspotFinance from '../components/hotspot/HotspotFinance';

/** The money of the guest Wi-Fi, a page of its own: only for whoever decides where it goes, the fleet admin. */
export default function WifiFinancePage() {
  const isFleetAdmin = useIsFleetAdmin();
  const devices = useQuery({ queryKey: ['devices'], queryFn: () => devicesApi.list().then((r) => r.data), staleTime: 60_000 });
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-bold text-gray-900 dark:text-white">Financeiro WiFi</h1>
        <p className="text-sm text-gray-500 dark:text-slate-400 mt-0.5">O faturamento das vendas de acesso à internet.</p>
      </div>
      {isFleetAdmin ? <HotspotFinance routers={((devices.data ?? []) as Device[]).filter((d) => d.hotspot_enabled)} />
        : <p className="card p-5 text-sm text-ink-2">Só o administrador geral vê o faturamento.</p>}
    </div>
  );
}
