import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import clsx from 'clsx';
import { RefreshCw } from 'lucide-react';
import { devicesApi, guestWifiApi } from '../services/api';
import type { Device } from '../types';
import { useAdminIn, useIsFleetAdmin } from '../hooks/useCanWrite';
import DevicePicker from '../components/common/DevicePicker';
import PortalRegistrations from '../components/guestPortal/PortalRegistrations';
import { errorText, Failure } from '../components/guestPortal/parts';
import HotspotPayments from '../components/hotspot/HotspotPayments';
import HotspotRouters from '../components/hotspot/HotspotRouters';
import HotspotUsage from '../components/hotspot/HotspotUsage';
import HotspotPlans from '../components/hotspot/HotspotPlans';
import OnlineGuests from '../components/hotspot/OnlineGuests';
import RouterHotspot from '../components/hotspot/RouterHotspot';
import Tabs from '../components/hotspot/Tabs';

type Tab = 'online' | 'usage' | 'routers' | 'plans' | 'payments' | 'registrations';

/** Every hotspot in one place: who is online, the routers, the plans, and who registered. The tab and router are in the address. */
export default function GuestWifiPage() {
  const isAdminIn = useAdminIn();
  const isFleetAdmin = useIsFleetAdmin();
  const [params, setParams] = useSearchParams();
  const wanted = params.get('tab');
  const routerId = Number(params.get('router')) || null;
  const go = (tab: Tab, router: number | null = null) => setParams({ tab, ...(router && { router: String(router) }) });

  const devices = useQuery({ queryKey: ['devices'], queryFn: () => devicesApi.list().then((r) => r.data), staleTime: 60_000 });
  // Only what was marked for it in its registration, so a production router is never one click away.
  const hosts = ((devices.data ?? []) as Device[]).filter((d) => d.hotspot_enabled && (d.device_type === 'wireless_ap' || d.device_type === 'router'));
  const administered = hosts.filter((d) => isAdminIn(d.site_id));
  const tab: Tab = wanted === 'routers' || ((wanted === 'plans' || wanted === 'payments') && isFleetAdmin) || ((wanted === 'registrations' || wanted === 'usage') && administered.length > 0) ? wanted : 'online';
  const open = tab === 'routers' ? hosts.find((d) => d.id === routerId) : undefined;

  const { data, error, isFetching, refetch } = useQuery({
    queryKey: ['hotspots-online'], queryFn: () => guestWifiApi.online().then((r) => r.data),
    refetchInterval: tab === 'online' ? 15_000 : 60_000, enabled: !open,
  });

  // Registrations: the router asked for, or else the first one with a hotspot.
  const chosen = administered.find((d) => d.id === routerId) ?? administered.find((d) => data?.routers.some((r) => r.id === d.id)) ?? administered[0];

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold text-gray-900 dark:text-white">Wi-Fi de visitantes</h1>
          <p className="text-sm text-gray-500 dark:text-slate-400 mt-0.5">Quem está online, os roteadores com hotspot, as vendas e os cadastros, em um só lugar.</p>
        </div>
        {!open && (tab === 'online' || tab === 'routers') && (
          <button className="btn-secondary flex items-center gap-2 self-start" disabled={isFetching} onClick={() => void refetch()}>
            <RefreshCw className={clsx('w-4 h-4', isFetching && 'animate-spin')} />Atualizar
          </button>
        )}
      </div>

      <Tabs value={tab} onChange={(t) => go(t)} tabs={[
        ['online', 'Usuários online'],
        ...(administered.length > 0 ? [['usage', 'Histórico de uso'] as [Tab, string]] : []),
        ['routers', 'Roteadores'],
        ...(isFleetAdmin ? [['plans', 'Planos'], ['payments', 'Pagamentos']] as [Tab, string][] : []),
        ...(administered.length > 0 ? [['registrations', 'Cadastros'] as [Tab, string]] : []),
      ]} />

      {open ? (
        <RouterHotspot key={open.id} device={open} others={hosts.filter((d) => d.id !== open.id && d.status === 'online')}
          onBack={() => go('routers')} onOnline={() => go('online', open.id)} />
      ) : tab === 'plans' ? (
        <HotspotPlans routers={hosts} />
      ) : tab === 'payments' ? (
        <HotspotPayments routers={hosts} />
      ) : tab === 'usage' ? (
        <HotspotUsage onPage={(id) => go('routers', id)} />
      ) : tab === 'registrations' && chosen ? (
        <>
          <div className="flex flex-wrap items-center gap-3 text-sm text-gray-700 dark:text-slate-300">
            <span>Cadastros feitos na página do roteador</span>
            <DevicePicker className="w-full sm:w-80" devices={administered} aria-label="Roteador" value={chosen.id} onChange={(id) => { if (id !== null) go('registrations', id); }} />
          </div>
          <PortalRegistrations key={chosen.id} deviceId={chosen.id} />
        </>
      ) : error && !data ? (
        <div className="card p-5"><Failure>{errorText(error, 'Não foi possível ver os hotspots agora.')}</Failure></div>
      ) : !data ? (
        <p className="card p-10 text-center text-sm text-gray-500 dark:text-slate-400"><RefreshCw className="w-4 h-4 animate-spin inline mr-2" />Procurando hotspots nos roteadores…</p>
      ) : tab === 'online' && data.routers.some((r) => r.state !== 'none') ? (
        <OnlineGuests data={data} router={data.routers.some((r) => r.id === routerId) ? routerId : null} onRouter={(id) => go('online', id)} onOpenRouter={(id) => go('routers', id)} />
      ) : (
        <HotspotRouters data={data} onOpen={(id) => go('routers', id)} onGuests={(id) => go('online', id)} />
      )}
    </div>
  );
}
