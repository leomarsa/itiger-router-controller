import { useDeferredValue, useId, useRef, useState } from 'react';
import { keepPreviousData, useInfiniteQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { RefreshCw, Search } from 'lucide-react';
import { guestPortalApi, type HotspotUsage as Usage, type UsageState } from '../../services/api';
import { useDateTimeFormat } from '../../hooks/useDateTimeFormat';
import { PERIODS, periodStart, type Period } from '../../utils/payments';
import { span } from '../../utils/usage';
import { dataLabel } from '../../utils/vouchers';
import { RecordDialog } from '../guestPortal/PortalRegistrations';
import { errorText, Failure } from '../guestPortal/parts';
import { Total } from './Total';
import { accessName, DataOf, LeftOf, OnlineTime, UsageBadge, USAGE_LABELS } from './UsageParts';

const TH = 'px-4 py-2.5 text-left text-xs font-semibold text-gray-500 dark:text-slate-400 uppercase whitespace-nowrap';
const TD = 'px-4 py-2.5 text-sm text-gray-700 dark:text-slate-300 align-top';
const LINK = 'text-blue-600 dark:text-blue-400 hover:underline';

/** Guest Wi-Fi, usage: each access of each guest, what was used of it and what is left. */
export default function HotspotUsage({ onPage }: { onPage: (router: number) => void }) {
  const id = useId();
  const [period, setPeriod] = useState<Period>('30');
  const [state, setState] = useState<UsageState | ''>('');
  const [router, setRouter] = useState<number | null>(null);
  const [text, setText] = useState('');
  const [record, setRecord] = useState<Usage | null>(null);
  const looking = useDeferredValue(text.trim());
  const filter = { from: periodStart(period), state, device_id: router, text: looking };
  // Refreshing by itself isn't somebody looking again: only a new filter goes on the record.
  const asked = useRef('');

  const { data, error, isFetching, refetch, hasNextPage, fetchNextPage } = useInfiniteQuery({
    queryKey: ['hotspot-usage', filter], initialPageParam: undefined as number | undefined, placeholderData: keepPreviousData, refetchInterval: 60_000, retry: false, gcTime: 0,
    queryFn: async ({ pageParam }) => {
      const key = JSON.stringify(filter);
      const r = await guestPortalApi.usage({ ...filter, before: pageParam, again: asked.current === key });
      asked.current = key;
      return r.data;
    },
    getNextPageParam: (last) => (last.more ? last.rows[last.rows.length - 1]?.id : undefined),
  });
  if (error && !data) return <div className="card p-5"><Failure>{errorText(error, 'Não foi possível carregar o histórico de uso.')}</Failure></div>;
  if (!data) return null;
  const rows = data.pages.flatMap((p) => p.rows);
  const { totals, routers } = data.pages[0]!;
  const silent = routers.filter((r) => !r.keeps);
  const select = 'input w-full';

  return (
    <div className="space-y-4">
      <div className="grid sm:grid-cols-3 gap-4">
        <Total name="Acessos" value={String(totals.accesses)} note={totals.online === 1 ? '1 online agora' : `${totals.online} online agora`} />
        <Total name="Tempo online" value={span(totals.online_seconds)} note="Soma de todas as conexões." />
        <Total name="Consumo" value={dataLabel(totals.downloaded + totals.uploaded)} note={`Baixou ${dataLabel(totals.downloaded)}, enviou ${dataLabel(totals.uploaded)}`} />
      </div>
      {silent.length > 0 && (
        <div className="card p-4 text-sm text-gray-700 dark:text-slate-300 space-y-2">
          <p>O consumo não está sendo guardado nestes roteadores, porque o aviso de privacidade deles ainda não fala disso. Na página do visitante, marque Guardar o consumo de cada acesso, confira os textos e salve.</p>
          <p className="flex flex-wrap gap-x-4 gap-y-1">{silent.map((r) => <button key={r.id} className={LINK} onClick={() => onPage(r.id)}>{r.name}</button>)}</p>
        </div>
      )}
      <div className="card overflow-hidden">
        <div className="p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 border-b border-gray-200 dark:border-slate-700">
          <div>
            <label className="label" htmlFor={`${id}-period`}>Período</label>
            <select id={`${id}-period`} className={select} value={period} onChange={(e) => setPeriod(e.target.value as Period)}>
              {(['today', '7', '30', 'month', 'all'] as Period[]).map((p) => <option key={p} value={p}>{PERIODS[p]}</option>)}
            </select>
          </div>
          <div>
            <label className="label" htmlFor={`${id}-state`}>Situação</label>
            <select id={`${id}-state`} className={select} value={state} onChange={(e) => setState(e.target.value as UsageState | '')}>
              <option value="">Todas</option>
              {(Object.keys(USAGE_LABELS) as UsageState[]).map((s) => <option key={s} value={s}>{USAGE_LABELS[s]}</option>)}
            </select>
          </div>
          <div>
            <label className="label" htmlFor={`${id}-router`}>Roteador</label>
            <select id={`${id}-router`} className={select} value={router ?? ''} onChange={(e) => setRouter(Number(e.target.value) || null)}>
              <option value="">Todos os roteadores</option>
              {routers.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
            </select>
          </div>
          <div>
            <label className="label" htmlFor={`${id}-text`}>Buscar</label>
            <div className="relative">
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" aria-hidden />
              <input id={`${id}-text`} className="input w-full pl-9" autoComplete="off" placeholder="Código, CPF ou aparelho" value={text} onChange={(e) => setText(e.target.value)} />
            </div>
          </div>
        </div>
        <div className="px-4 py-3 flex flex-wrap items-center gap-2 border-b border-gray-200 dark:border-slate-700">
          <p className="text-xs text-gray-500 dark:text-slate-400 mr-auto">Conferido nos roteadores a cada minuto. As consultas ficam na auditoria.</p>
          <button className="btn-secondary flex items-center gap-1.5" disabled={isFetching} onClick={() => void refetch()}><RefreshCw className={clsx('w-4 h-4', isFetching && 'animate-spin')} />Atualizar</button>
        </div>
        {error && <div className="p-4"><Failure>{errorText(error, 'Não foi possível carregar o histórico de uso.')}</Failure></div>}

        {rows.length === 0 ? <p className="p-8 text-center text-sm text-gray-500 dark:text-slate-400">Nenhum acesso com esses filtros. Só aparece aqui quem fez o cadastro na página do visitante.</p> : (
          <>
            <div className="relative overflow-x-auto max-lg:hidden">
              <table className="w-full">
                <thead className="bg-gray-50 dark:bg-slate-800/40 border-b border-gray-200 dark:border-slate-700">
                  <tr><th className={TH}>Visitante</th><th className={TH}>Acesso</th><th className={TH}>Período de uso</th><th className={TH}>Tempo online</th><th className={TH}>Consumo</th><th className={TH}>Quanto falta</th></tr>
                </thead>
                <tbody className="divide-y divide-gray-100 dark:divide-slate-700/50">
                  {rows.map((u) => (
                    <tr key={u.id}>
                      <td className={TD}><Who usage={u} onOpen={setRecord} /></td>
                      <td className={TD}><Access usage={u} /></td>
                      <td className={clsx(TD, 'whitespace-nowrap')}><When usage={u} /></td>
                      <td className={clsx(TD, 'whitespace-nowrap')}><OnlineTime usage={u} /></td>
                      <td className={clsx(TD, 'whitespace-nowrap')}><DataOf down={u.downloaded} up={u.uploaded} /></td>
                      <td className={TD}><LeftOf usage={u} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <ul className="lg:hidden divide-y divide-gray-100 dark:divide-slate-700/50">
              {rows.map((u) => (
                <li key={u.id} className="p-4 space-y-3 text-sm text-gray-700 dark:text-slate-300">
                  <Who usage={u} onOpen={setRecord} />
                  <Access usage={u} />
                  <dl className="grid grid-cols-2 gap-3">
                    <div><dt className="text-xs text-gray-500 dark:text-slate-400">Tempo online</dt><dd><OnlineTime usage={u} /></dd></div>
                    <div><dt className="text-xs text-gray-500 dark:text-slate-400">Consumo</dt><dd><DataOf down={u.downloaded} up={u.uploaded} /></dd></div>
                    <div className="col-span-2"><dt className="text-xs text-gray-500 dark:text-slate-400">Quanto falta</dt><dd><LeftOf usage={u} /></dd></div>
                    <div className="col-span-2"><dt className="text-xs text-gray-500 dark:text-slate-400">Período de uso</dt><dd><When usage={u} /></dd></div>
                  </dl>
                </li>
              ))}
            </ul>
          </>
        )}
        {hasNextPage && <div className="p-3 text-center border-t border-gray-200 dark:border-slate-700"><button className="btn-secondary" disabled={isFetching} onClick={() => void fetchNextPage()}>Mostrar mais</button></div>}
      </div>
      {record && <RecordDialog deviceId={record.device_id} id={record.registration_id} onClose={() => setRecord(null)} />}
    </div>
  );
}

const Who = ({ usage: u, onOpen }: { usage: Usage; onOpen: (u: Usage) => void }) => (
  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
    <button className={clsx(LINK, 'font-medium text-left')} aria-label={`Abrir o cadastro de ${u.name}`} onClick={() => onOpen(u)}>{u.name}</button>
    <UsageBadge state={u.state} />
  </div>
);

const Access = ({ usage: u }: { usage: Usage }) => (
  <div className="break-words">{accessName(u)}<span className="block text-xs text-gray-500 dark:text-slate-400"><span className="font-mono">{u.code}</span>{` · ${u.place}`}</span></div>
);

function When({ usage: u }: { usage: Usage }) {
  const { formatDateTime } = useDateTimeFormat();
  if (!u.started_at || !u.last_seen_at) return <>Ainda não conectou</>;
  return <>{formatDateTime(u.started_at)}<span className="block text-xs text-gray-500 dark:text-slate-400">{u.state === 'online' ? 'Online agora' : `Visto até ${formatDateTime(u.last_seen_at)}`}</span></>;
}
