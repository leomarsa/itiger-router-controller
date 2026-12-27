import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import clsx from 'clsx';
import { RefreshCw } from 'lucide-react';
import { devicesApi, guestWifiApi } from '../services/api';
import type { Device } from '../types';
import { useAdminIn, useCanWrite } from '../hooks/useCanWrite';
import DevicePicker from '../components/common/DevicePicker';
import PortalRegistrations from '../components/guestPortal/PortalRegistrations';
import { errorText, Failure } from '../components/guestPortal/parts';
import HotspotRouters from '../components/hotspot/HotspotRouters';
import OnlineGuests from '../components/hotspot/OnlineGuests';
import RouterHotspot from '../components/hotspot/RouterHotspot';
import Tabs from '../components/hotspot/Tabs';

type Tab = 'online' | 'routers' | 'registrations';
const ONLINE = ['hotspots-online'];

/** Every hotspot in one place: who is online, the routers, and who registered. The tab and router are in the address. */
export default function GuestWifiPage() {
  const qc = useQueryClient();
  const canWrite = useCanWrite();
  const isAdminIn = useAdminIn();
  const [params, setParams] = useSearchParams();
  const wanted = params.get('tab');
  const routerId = Number(params.get('router')) || null;
  const go = (tab: Tab, router: number | null = null) => setParams({ tab, ...(router && { router: String(router) }) });

  const devices = useQuery({ queryKey: ['devices'], queryFn: () => devicesApi.list().then((r) => r.data), staleTime: 60_000 });
  // Hotspots belong on the device that serves the guest network: an AP or the
  // gateway router. Switches (and 'other') aren't sensible portal hosts.
  const hosts = ((devices.data ?? []) as Device[]).filter((d) => d.device_type === 'wireless_ap' || d.device_type === 'router');
  const administered = hosts.filter((d) => isAdminIn(d.site_id));
  const tab: Tab = wanted === 'routers' || (wanted === 'registrations' && administered.length > 0) ? wanted : 'online';
  const open = tab === 'routers' ? hosts.find((d) => d.id === routerId) : undefined;

  const { data, error, isFetching } = useQuery({
    queryKey: ONLINE, queryFn: () => guestWifiApi.online().then((r) => r.data),
    refetchInterval: tab === 'online' ? 15_000 : 60_000, enabled: !open,
  });
  // Also looks at the routers that had no hotspot a moment ago.
  const again = useMutation({ mutationFn: () => guestWifiApi.online(true).then((r) => r.data), onSuccess: (fresh) => qc.setQueryData(ONLINE, fresh) });

  // Registrations: the router asked for, or else the first one with a hotspot.
  const chosen = administered.find((d) => d.id === routerId) ?? administered.find((d) => data?.routers.some((r) => r.id === d.id)) ?? administered[0];

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold text-gray-900 dark:text-white">Wi-Fi de visitantes</h1>
          <p className="text-sm text-gray-500 dark:text-slate-400 mt-0.5">Quem está online, os roteadores com hotspot e os cadastros, em um só lugar.</p>
        </div>
        {!open && tab !== 'registrations' && (
          <button className="btn-secondary flex items-center gap-2 self-start" disabled={again.isPending} onClick={() => again.mutate()}>
            <RefreshCw className={clsx('w-4 h-4', (isFetching || again.isPending) && 'animate-spin')} />Atualizar
          </button>
        )}
      </div>

      <Tabs value={tab} onChange={(t) => go(t)} tabs={[
        ['online', 'Usuários online'], ['routers', 'Roteadores'],
        ...(administered.length > 0 ? [['registrations', 'Cadastros'] as [Tab, string]] : []),
      ]} />

      {open ? (
        <RouterHotspot key={open.id} device={open} others={hosts.filter((d) => d.id !== open.id && d.status === 'online')}
          onBack={() => go('routers')} onOnline={() => go('online', open.id)} />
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
      ) : tab === 'online' && data.routers.length > 0 ? (
        <OnlineGuests data={data} router={data.routers.some((r) => r.id === routerId) ? routerId : null} onRouter={(id) => go('online', id)} onOpenRouter={(id) => go('routers', id)} />
      ) : (
        <HotspotRouters data={data} hosts={hosts} canAdd={canWrite} onOpen={(id) => go('routers', id)} onGuests={(id) => go('online', id)} />
      )}
    </div>
  );
}
