import { useQuery } from '@tanstack/react-query';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { devicesApi, guestWifiApi } from '../services/api';
import type { Device } from '../types';
import { useAdminIn, useIsFleetAdmin } from '../hooks/useCanWrite';
import { hotspotHosts } from '../utils/hotspotOnline';
import DevicePicker from '../components/common/DevicePicker';
import PortalRegistrations from '../components/guestPortal/PortalRegistrations';
import HotspotFinance from '../components/hotspot/HotspotFinance';
import HotspotPayments from '../components/hotspot/HotspotPayments';
import HotspotPlans from '../components/hotspot/HotspotPlans';
import HotspotUsage from '../components/hotspot/HotspotUsage';
import { useSalesFilter } from '../components/hotspot/SalesFilter';
import Tabs from '../components/hotspot/Tabs';

type Tab = 'summary' | 'revenue' | 'payments' | 'plans' | 'usage' | 'registrations';

/**
 * What the guest Wi-Fi sells, to whom, and what it brings in. The money and the
 * plans are the fleet admin's; the usage and the registrations, of whoever
 * administers a router with a hotspot.
 */
export default function WifiFinancePage() {
  const isAdminIn = useAdminIn();
  const isFleetAdmin = useIsFleetAdmin();
  const navigate = useNavigate();
  const sales = useSalesFilter();
  const [params, setParams] = useSearchParams();
  const wanted = params.get('tab');
  const routerId = Number(params.get('router')) || null;
  const go = (tab: Tab, router: number | null = null) => setParams({ tab, ...(router && { router: String(router) }) });

  const devices = useQuery({ queryKey: ['devices'], queryFn: () => devicesApi.list().then((r) => r.data), staleTime: 60_000 });
  const hosts = hotspotHosts((devices.data ?? []) as Device[]);
  const administered = hosts.filter((d) => isAdminIn(d.site_id));
  const tabs: [Tab, string][] = [
    ...(isFleetAdmin ? [['summary', 'Resumo'], ['revenue', 'Faturamento'], ['payments', 'Pagamentos'], ['plans', 'Planos']] as [Tab, string][] : []),
    ...(administered.length > 0 ? [['usage', 'Histórico de uso'], ['registrations', 'Cadastros']] as [Tab, string][] : []),
  ];
  const tab = (tabs.find(([key]) => key === wanted) ?? tabs[0])?.[0];

  // Registrations: the router asked for, or else the first one with a hotspot.
  const online = useQuery({ queryKey: ['hotspots-online'], queryFn: () => guestWifiApi.online().then((r) => r.data), staleTime: 60_000, enabled: tab === 'registrations' && !routerId });
  const chosen = administered.find((d) => d.id === routerId) ?? administered.find((d) => online.data?.routers.some((r) => r.id === d.id)) ?? administered[0];

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-bold text-ink">Financeiro WiFi</h1>
        <p className="text-sm text-ink-3 mt-0.5">As vendas de acesso à internet, os planos e os visitantes.</p>
      </div>
      {tab && <Tabs value={tab} onChange={(t) => go(t)} tabs={tabs} />}
      {!tab ? (
        !devices.isLoading && <p className="card p-5 text-sm text-ink-2">Só quem administra um roteador com hotspot vê esta página.</p>
      ) : tab === 'summary' || tab === 'revenue' ? (
        <HotspotFinance routers={hosts} sales={sales} view={tab} />
      ) : tab === 'payments' ? (
        <HotspotPayments routers={hosts} sales={sales} />
      ) : tab === 'plans' ? (
        <HotspotPlans routers={hosts} />
      ) : tab === 'usage' ? (
        <HotspotUsage onPage={(id) => navigate(`/wireless/guest?tab=routers&router=${id}`)} />
      ) : chosen && (
        <>
          <div className="flex flex-wrap items-center gap-3 text-sm text-ink-2">
            <span>Cadastros feitos na página do roteador</span>
            <DevicePicker className="w-full sm:w-80" devices={administered} aria-label="Roteador" value={chosen.id} onChange={(id) => { if (id !== null) go('registrations', id); }} />
          </div>
          <PortalRegistrations key={chosen.id} deviceId={chosen.id} />
        </>
      )}
    </div>
  );
}
