import { useState } from 'react';
import clsx from 'clsx';
import { Plus, Router as RouterIcon } from 'lucide-react';
import type { HotspotsOnline } from '../../services/api';
import type { Device } from '../../types';
import { fullness } from '../../utils/hotspotOnline';
import { hasRadios } from '../../utils/wireless';
import DevicePicker from '../common/DevicePicker';

const STATES = { online: ['Funcionando', 'bg-green-500'], off: ['Hotspot desligado', 'bg-gray-400'], offline: ['Roteador offline', 'bg-red-500'], unreachable: ['Sem resposta', 'bg-amber-500'] } as const;

/** Every router with a hotspot, how it is doing, and the way to set up another. */
export default function HotspotRouters({ data, hosts, canAdd, onOpen, onGuests }: {
  data: HotspotsOnline; hosts: Device[]; canAdd: boolean; onOpen: (id: number) => void; onGuests: (id: number) => void;
}) {
  const [adding, setAdding] = useState<number | null>(null);
  const without = hosts.filter((d) => !data.routers.some((r) => r.id === d.id));
  return (
    <div className="space-y-5">
      {data.routers.length === 0 ? (
        <p className="card p-8 text-center text-sm text-gray-500 dark:text-slate-400">Nenhum roteador com hotspot ainda.</p>
      ) : (
        <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {data.routers.map((r) => {
            const guests = data.guests.filter((g) => g.device_id === r.id).length;
            const full = fullness(guests, r.max_active);
            const [state, dot] = STATES[r.state === 'online' && r.servers.every((s) => s.disabled) ? 'off' : r.state];
            return (
              <li key={r.id} className="card p-5 flex flex-col gap-4">
                <div className="flex items-start gap-3">
                  <RouterIcon className="w-5 h-5 flex-shrink-0 mt-0.5 text-gray-400" aria-hidden />
                  <div className="min-w-0 flex-1">
                    <h2 className="text-sm font-semibold text-gray-900 dark:text-white break-words">{r.name}</h2>
                    <p className="text-xs text-gray-500 dark:text-slate-400 break-words">{[r.site_name, ...r.servers.map((s) => s.interface)].filter(Boolean).join(' · ')}</p>
                  </div>
                  <span className="flex items-center gap-1.5 text-xs text-gray-600 dark:text-slate-300 whitespace-nowrap"><span className={clsx('w-2 h-2 rounded-full', dot)} aria-hidden />{state}</span>
                </div>
                {r.state === 'online' && (
                  <div>
                    <p className="text-sm text-gray-700 dark:text-slate-300">
                      <strong className="text-2xl font-bold text-gray-900 dark:text-white mr-1.5 tabular-nums">{guests}</strong>
                      {r.max_active ? `online, de até ${r.max_active} pela licença` : 'online'}
                    </p>
                    {r.max_active && (
                      <div className="mt-2 h-1.5 rounded-full bg-gray-100 dark:bg-slate-700 overflow-hidden" aria-hidden>
                        <div className={clsx('h-full rounded-full', full >= 0.9 ? 'bg-red-500' : full >= 0.7 ? 'bg-amber-500' : 'bg-blue-600')} style={{ width: `${full * 100}%` }} />
                      </div>
                    )}
                  </div>
                )}
                <div className="flex flex-wrap gap-2 mt-auto">
                  <button className="btn-primary" aria-label={`Gerenciar ${r.name}`} onClick={() => onOpen(r.id)}>Gerenciar</button>
                  {guests > 0 && <button className="btn-secondary" aria-label={`Ver usuários de ${r.name}`} onClick={() => onGuests(r.id)}>Ver usuários</button>}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {canAdd && without.length > 0 && (
        <section className="card p-5 space-y-3">
          <div>
            <h2 className="text-sm font-semibold text-gray-900 dark:text-white">Configurar outro roteador</h2>
            <p className="text-xs text-gray-500 dark:text-slate-400 mt-0.5">Escolha um equipamento já cadastrado. Você confere cada passo antes de aplicar.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <DevicePicker className="w-full sm:w-80" devices={without} aria-label="Equipamento" pickOnly
              describe={(d) => (d.device_type === 'wireless_ap' ? 'AP' : hasRadios(d) ? 'Router with Wi-Fi' : 'Router')}
              unavailable={(d) => (d.status === 'online' ? null : 'offline')}
              value={adding} onChange={setAdding} />
            <button className="btn-primary flex items-center gap-1.5" disabled={adding === null} onClick={() => { if (adding !== null) onOpen(adding); }}><Plus className="w-4 h-4" />Configurar</button>
          </div>
        </section>
      )}
    </div>
  );
}
