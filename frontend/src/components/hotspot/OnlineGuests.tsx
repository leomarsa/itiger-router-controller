import { useId, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { AlertTriangle, Search } from 'lucide-react';
import { guestWifiApi, type HotspotGuest, type HotspotRouter, type HotspotsOnline } from '../../services/api';
import { useDateTimeFormat } from '../../hooks/useDateTimeFormat';
import { findGuests, timeTo } from '../../utils/hotspotOnline';
import { dataLabel } from '../../utils/vouchers';
import { RecordDialog } from '../guestPortal/PortalRegistrations';
import { Dialog, errorText, Failure } from '../guestPortal/parts';

const KINDS: Record<HotspotGuest['kind'], string> = { voucher: 'Voucher', free: 'Grátis', login: 'Login do roteador' };
const TH = 'px-4 py-2.5 text-left text-xs font-semibold text-gray-500 dark:text-slate-400 uppercase whitespace-nowrap';
const TD = 'px-4 py-2.5 text-sm text-gray-700 dark:text-slate-300 whitespace-nowrap align-top';
const LINK = 'text-blue-600 dark:text-blue-400 hover:underline';
const SHOWN = 100;

interface Row { guest: HotspotGuest; router: HotspotRouter }

/** Everyone on every hotspot, each with the router they are on. */
export default function OnlineGuests({ data, router, onRouter, onOpenRouter }: {
  data: HotspotsOnline;
  /** Only this router's guests; null for all. */
  router: number | null;
  onRouter: (id: number | null) => void;
  onOpenRouter: (id: number) => void;
}) {
  const id = useId();
  const [text, setText] = useState('');
  const [limit, setLimit] = useState(SHOWN);
  const [leaving, setLeaving] = useState<Row | null>(null);
  const [record, setRecord] = useState<Row | null>(null);
  const rows = findGuests(data, { text, router });
  const shown = rows.slice(0, limit);
  const silent = data.routers.filter((r) => (r.state === 'offline' || r.state === 'unreachable') && (router === null || r.id === router));

  return (
    <div className="space-y-4">
      {silent.length > 0 && (
        <p className="card p-4 flex items-start gap-2 text-sm text-gray-700 dark:text-slate-300">
          <AlertTriangle className="w-4 h-4 flex-shrink-0 mt-0.5 text-amber-500" />
          <span className="min-w-0 break-words">{`Sem resposta agora, então os visitantes não aparecem na lista: ${silent.map((r) => r.name).join(', ')}.`}</span>
        </p>
      )}
      <div className="card overflow-hidden">
        <div className="p-4 flex flex-wrap items-end gap-3 border-b border-gray-200 dark:border-slate-700">
          <h2 className="text-sm font-semibold text-gray-900 dark:text-white mr-auto self-center" role="status">
            {rows.length === 1 ? '1 usuário online' : `${rows.length} usuários online`}
          </h2>
          <div className="max-sm:w-full">
            <label className="label" htmlFor={`${id}-router`}>Roteador</label>
            <select id={`${id}-router`} className="input w-full sm:w-60" value={router ?? ''} onChange={(e) => onRouter(Number(e.target.value) || null)}>
              <option value="">Todos os roteadores</option>
              {data.routers.map((r) => <option key={r.id} value={r.id}>{`${r.name} (${data.guests.filter((g) => g.device_id === r.id).length})`}</option>)}
            </select>
          </div>
          <div className="max-sm:w-full">
            <label className="label" htmlFor={`${id}-text`}>Buscar</label>
            <div className="relative">
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" aria-hidden />
              <input id={`${id}-text`} className="input w-full sm:w-60 pl-9" autoComplete="off" placeholder="Acesso, IP ou aparelho" value={text} onChange={(e) => setText(e.target.value)} />
            </div>
          </div>
        </div>

        {rows.length === 0 ? (
          <p className="p-8 text-center text-sm text-gray-500 dark:text-slate-400">
            {text || router !== null ? 'Ninguém online com esse filtro.' : 'Ninguém está usando o Wi-Fi de visitantes agora.'}
          </p>
        ) : (
          <>
            <div className="relative overflow-x-auto max-md:hidden">
              <table className="w-full">
                <thead className="bg-gray-50 dark:bg-slate-800/40 border-b border-gray-200 dark:border-slate-700">
                  <tr>
                    <th className={TH}>Usuário</th><th className={TH}>Roteador</th><th className={TH}>Aparelho</th>
                    <th className={TH}>Tempo</th><th className={TH}>Consumo</th><th className={TH}><span className="sr-only">Ações</span></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 dark:divide-slate-700/50">
                  {shown.map((row) => (
                    <tr key={`${row.router.id} ${row.guest.id}`}>
                      <td className={TD}><Who row={row} /></td>
                      <td className={TD}><Where row={row} onOpen={onOpenRouter} /></td>
                      <td className={clsx(TD, 'tabular-nums')}>{row.guest.ip || '—'}<span className="block text-xs text-gray-500 dark:text-slate-400">{row.guest.mac}</span></td>
                      <td className={TD}><Time guest={row.guest} /></td>
                      <td className={clsx(TD, 'tabular-nums')}><Traffic guest={row.guest} /></td>
                      <td className={clsx(TD, 'text-right space-x-3')}><Actions row={row} onLeave={setLeaving} onRecord={setRecord} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <ul className="md:hidden divide-y divide-gray-100 dark:divide-slate-700/50">
              {shown.map((row) => (
                <li key={`${row.router.id} ${row.guest.id}`} className="p-4 space-y-2 text-sm text-gray-700 dark:text-slate-300">
                  <div className="flex items-start justify-between gap-3"><div className="min-w-0"><Who row={row} /></div><div className="text-right min-w-0"><Where row={row} onOpen={onOpenRouter} /></div></div>
                  <div className="flex items-start justify-between gap-3 tabular-nums"><div><Time guest={row.guest} /></div><div className="text-right"><Traffic guest={row.guest} /></div></div>
                  <div className="text-xs text-gray-500 dark:text-slate-400">{`${row.guest.ip} · ${row.guest.mac}`}</div>
                  <div className="flex gap-5 empty:hidden"><Actions row={row} onLeave={setLeaving} onRecord={setRecord} /></div>
                </li>
              ))}
            </ul>
          </>
        )}
        {rows.length > limit && (
          <div className="p-3 text-center border-t border-gray-200 dark:border-slate-700">
            <button className="btn-secondary" onClick={() => setLimit(limit + SHOWN)}>{`Mostrar mais (${rows.length - limit})`}</button>
          </div>
        )}
      </div>
      {leaving && <LeaveDialog row={leaving} onClose={() => setLeaving(null)} />}
      {record?.guest.registration_id && <RecordDialog deviceId={record.router.id} id={record.guest.registration_id} onClose={() => setRecord(null)} />}
    </div>
  );
}

const Who = ({ row: { guest } }: { row: Row }) => (
  <>
    <span className="font-mono font-medium text-gray-900 dark:text-white break-all">{guest.user || '—'}</span>
    <span className="block text-xs text-gray-500 dark:text-slate-400">{KINDS[guest.kind]}</span>
  </>
);

const Where = ({ row: { router }, onOpen }: { row: Row; onOpen: (id: number) => void }) => (
  <>
    <button className={clsx(LINK, 'text-left max-w-full break-words whitespace-normal')} onClick={() => onOpen(router.id)}>{router.name}</button>
    {router.site_name && <span className="block text-xs text-gray-500 dark:text-slate-400">{router.site_name}</span>}
  </>
);

function Time({ guest }: { guest: HotspotGuest }) {
  const { formatDateTime } = useDateTimeFormat();
  return (
    <>
      <span title={formatDateTime(guest.since)}>{`Online há ${timeTo(guest.since)}`}</span>
      <span className="block text-xs text-gray-500 dark:text-slate-400" title={guest.ends_at ? formatDateTime(guest.ends_at) : undefined}>
        {guest.ends_at ? `Termina em ${timeTo(guest.ends_at)}` : 'Sem hora para terminar'}
      </span>
    </>
  );
}

const Traffic = ({ guest }: { guest: HotspotGuest }) => (
  <>{`Baixou ${dataLabel(guest.downloaded)}`}<span className="block text-xs text-gray-500 dark:text-slate-400">{`Enviou ${dataLabel(guest.uploaded)}`}</span></>
);

function Actions({ row, onLeave, onRecord }: { row: Row; onLeave: (row: Row) => void; onRecord: (row: Row) => void }) {
  return (
    <>
      {row.guest.registration_id !== null && <button className={LINK} onClick={() => onRecord(row)}>Ver cadastro</button>}
      {row.router.can_write && <button className="text-red-600 dark:text-red-400 hover:underline" aria-label={`Desconectar ${row.guest.user}`} onClick={() => onLeave(row)}>Desconectar</button>}
    </>
  );
}

function LeaveDialog({ row: { guest, router }, onClose }: { row: Row; onClose: () => void }) {
  const qc = useQueryClient();
  const leave = useMutation({
    meta: { inlineError: true },
    mutationFn: (block: boolean) => guestWifiApi.takeOffline(guest, block),
    onSuccess: onClose,
    // Also after a refusal: the guest may have left on their own.
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: ['hotspots-online'] });
      void qc.invalidateQueries({ queryKey: ['guest-wifi-users', router.id] });
    },
  });
  const choice = (block: boolean, title: string, note: string, className: string) => (
    <div className="flex flex-col sm:flex-row sm:items-center gap-3 rounded-lg border border-gray-200 dark:border-slate-700 p-4">
      <p className="text-sm text-gray-700 dark:text-slate-300 flex-1">{note}</p>
      <button className={clsx(className, 'whitespace-nowrap')} disabled={leave.isPending} onClick={() => leave.mutate(block)}>
        {leave.isPending && leave.variables === block ? 'Aguarde…' : title}
      </button>
    </div>
  );
  return (
    <Dialog title={`Desconectar ${guest.user}`} onClose={onClose}>
      <p className="text-sm text-gray-700 dark:text-slate-300">{`Está no roteador ${router.name}, com o IP ${guest.ip}.`}</p>
      {choice(false, 'Só desconectar', 'Sai da internet agora, mas pode entrar de novo com o mesmo acesso enquanto ele valer.', 'btn-secondary')}
      {choice(true, 'Encerrar o acesso', 'Sai agora, e o acesso deixa de valer em todos os aparelhos que o usam.', 'btn-danger')}
      {leave.error && <Failure>{errorText(leave.error, 'Não foi possível desconectar.')}</Failure>}
    </Dialog>
  );
}
