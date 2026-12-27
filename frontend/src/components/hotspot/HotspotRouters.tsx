import { Link } from 'react-router-dom';
import clsx from 'clsx';
import { Router as RouterIcon } from 'lucide-react';
import type { HotspotsOnline } from '../../services/api';
import { fullness } from '../../utils/hotspotOnline';

const STATES = { online: ['Funcionando', 'bg-green-500'], off: ['Hotspot desligado', 'bg-gray-400'], none: ['Falta configurar', 'bg-blue-500'], offline: ['Roteador offline', 'bg-red-500'], unreachable: ['Sem resposta', 'bg-amber-500'] } as const;

/** Every router marked for a hotspot, and how it is doing. */
export default function HotspotRouters({ data, onOpen, onGuests }: {
  data: HotspotsOnline; onOpen: (id: number) => void; onGuests: (id: number) => void;
}) {
  return (
    <div className="space-y-5">
      {data.routers.length === 0 ? (
        <p className="card p-8 text-center text-sm text-gray-500 dark:text-slate-400">Nenhum equipamento liberado para o Wi-Fi de visitantes ainda.</p>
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
                  <button className="btn-primary" aria-label={r.state === 'none' ? `Configurar ${r.name}` : `Gerenciar ${r.name}`} onClick={() => onOpen(r.id)}>{r.state === 'none' ? 'Configurar' : 'Gerenciar'}</button>
                  {guests > 0 && <button className="btn-secondary" aria-label={`Ver usuários de ${r.name}`} onClick={() => onGuests(r.id)}>Ver usuários</button>}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <p className="text-sm text-gray-500 dark:text-slate-400">
        Só aparecem aqui os equipamentos com a opção Hotspot ligada. Para liberar outro, abra <Link className="text-blue-600 dark:text-blue-400 hover:underline" to="/devices">Equipamentos</Link>, edite o equipamento e marque Hotspot.
      </p>
    </div>
  );
}
