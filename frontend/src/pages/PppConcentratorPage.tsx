import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, ArrowDown, ArrowUp, ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, Search, Star, Users } from 'lucide-react';
import clsx from 'clsx';
import { pppApi, type PppClient, type PppConcentrator, type PppRange } from '../services/api';
import { useCanWrite } from '../hooks/useCanWrite';
import { useDateTimeFormat } from '../hooks/useDateTimeFormat';
import { apiErrorMessage } from '../utils/apiError';
import SortableHeader from '../components/common/SortableHeader';
import RouterHealth from '../components/ppp/RouterHealth';
import ClientPanel from '../components/ppp/ClientPanel';
import StateBadge from '../components/ppp/StateBadge';
import { OnlineChart, TrafficChart } from '../components/ppp/PppCharts';
import {
  bitRate, filterClients, isStale, lasted, pageOf, routerTime, serviceName, since, sortClients, stateOf, volume, type ClientFilter, type SortKey,
} from '../utils/ppp';
import { LOCALE } from '../i18n/language';

/** The fast poll's own pace: asking more often shows nothing new. */
const REFRESH = 30_000;
const PAGE_SIZES = [20, 50, 100];
const PAGE_SIZE_KEY = 'itiger-ppp-page-size';
function savedPageSize(): number {
  const n = Number(localStorage.getItem(PAGE_SIZE_KEY));
  return PAGE_SIZES.includes(n) ? n : PAGE_SIZES[0]!;
}

const RANGES: { id: PppRange; name: string }[] = [
  { id: '1h', name: '1 h' }, { id: '6h', name: '6 h' }, { id: '24h', name: '24 h' }, { id: '7d', name: '7 dias' }, { id: '30d', name: '30 dias' },
];

function Tile({ name, value, note, color }: { name: string; value: string; note?: string; color?: string }) {
  return (
    <div className="card p-4 min-w-0">
      <div className="text-xs text-ink-3">{name}</div>
      <div className="mt-1 text-xl font-semibold text-ink tabular-nums" style={color ? { color } : undefined}>{value}</div>
      {note && <div className="mt-0.5 text-xs text-ink-3">{note}</div>}
    </div>
  );
}

/** One key per row: a user connected twice has a row for each. */
const keyOf = (c: PppClient) => `${c.name}\u0000${c.session_id ?? ''}`;

function Pager({ view, total, size, onPage, onSize }: {
  view: { page: number; pages: number; from: number; to: number }; total: number; size: number; onPage: (n: number) => void; onSize: (n: number) => void;
}) {
  const arrow = (label: string, to: number, off: boolean, Icon: typeof ChevronLeft) => (
    <button onClick={() => onPage(to)} disabled={off} aria-label={label} title={label} className="btn-secondary p-1.5 disabled:opacity-40"><Icon className="w-4 h-4" /></button>
  );
  return (
    <nav className="p-3 px-4 flex flex-wrap items-center justify-between gap-3 text-xs text-ink-3" aria-label="Páginas da lista de clientes">
      <span className="tabular-nums">{`${view.from} a ${view.to} de ${total.toLocaleString(LOCALE)}`}</span>
      <div className="flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-2 whitespace-nowrap">Por página
          <select className="input text-xs py-1 !w-auto" value={size} onChange={(e) => onSize(Number(e.target.value))}>
            {PAGE_SIZES.map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
        </label>
        <div className="flex items-center gap-1">
          {arrow('Primeira página', 1, view.page === 1, ChevronsLeft)}
          {arrow('Página anterior', view.page - 1, view.page === 1, ChevronLeft)}
          <span className="px-2 text-ink-2 tabular-nums whitespace-nowrap" aria-live="polite">{`pág. ${view.page} de ${view.pages}`}</span>
          {arrow('Próxima página', view.page + 1, view.page === view.pages, ChevronRight)}
          {arrow('Última página', view.pages, view.page === view.pages, ChevronsRight)}
        </div>
      </div>
    </nav>
  );
}

function Clients({ deviceId, onOpen }: { deviceId: number; onOpen: (name: string) => void }) {
  const [filter, setFilter] = useState<ClientFilter>({ state: 'all', service: '', search: '' });
  const [sort, setSort] = useState<{ key: SortKey; dir: 'asc' | 'desc' }>({ key: 'client', dir: 'asc' });
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(savedPageSize);
  const { data, isLoading, isError, error } = useClients(deviceId);
  const { watch, canWatch, watchError } = useWatch(deviceId);

  const rows = useMemo(() => sortClients(filterClients(data ?? [], filter), sort.key, sort.dir), [data, filter, sort]);
  const counts = useMemo(() => {
    const n = { all: 0, online: 0, offline: 0, disabled: 0, watched: 0 };
    for (const c of data ?? []) { n.all++; n[stateOf(c)]++; if (c.watched) n.watched++; }
    return n;
  }, [data]);
  const services = useMemo(() => [...new Set((data ?? []).map((c) => c.service ?? c.user_service))].sort(), [data]);
  const set = (f: Partial<ClientFilter>) => { setFilter((v) => ({ ...v, ...f })); setPage(1); };
  // The search, filters and order cover every client; only then is it cut into pages.
  const view = pageOf(rows, page, size);
  const resize = (n: number) => { localStorage.setItem(PAGE_SIZE_KEY, String(n)); setSize(n); setPage(1); };
  const header = (key: SortKey, label: string, right = false) => (
    <th className={clsx('py-2 px-3 font-medium', right && 'text-right')}>
      <SortableHeader label={label} active={sort.key === key} dir={sort.dir} align={right ? 'right' : 'left'}
        onClick={() => { setSort((s) => ({ key, dir: s.key === key ? (s.dir === 'asc' ? 'desc' : 'asc') : right ? 'desc' : 'asc' })); setPage(1); }} />
    </th>
  );
  const states: { id: ClientFilter['state']; name: string; n: number }[] = [
    { id: 'all', name: 'Todos', n: counts.all }, { id: 'online', name: 'Conectados', n: counts.online },
    { id: 'offline', name: 'Desconectados', n: counts.offline }, { id: 'disabled', name: 'Desativados', n: counts.disabled },
    { id: 'watched', name: 'Acompanhados', n: counts.watched },
  ];

  return (
    <section className="card">
      <div className="p-4 flex flex-wrap items-center gap-3">
        <h2 className="text-sm font-semibold text-ink mr-2">Clientes</h2>
        <div className="flex flex-wrap gap-1" role="group" aria-label="Situação">
          {states.map((s) => (
            <button key={s.id} onClick={() => set({ state: s.id })} aria-pressed={filter.state === s.id}
              className={clsx('px-2.5 py-1 rounded-lg text-xs font-medium', filter.state === s.id ? 'bg-surface-3 text-ink' : 'text-ink-3 hover:text-ink')}>
              {s.name} <span className="tabular-nums">{s.n}</span>
            </button>
          ))}
        </div>
        <div className="flex flex-1 basis-60 gap-2 sm:justify-end">
          {services.length > 1 && (
            <select className="input text-xs py-1.5 !w-auto" value={filter.service} onChange={(e) => set({ service: e.target.value })} aria-label="Serviço">
              <option value="">Todos os serviços</option>
              {services.map((s) => <option key={s} value={s}>{serviceName(s)}</option>)}
            </select>
          )}
          <label className="relative flex-1 sm:max-w-64">
            <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-3" />
            <input className="input text-xs py-1.5 !pl-8" value={filter.search} onChange={(e) => set({ search: e.target.value })}
              placeholder="Buscar por nome, IP, MAC ou perfil" aria-label="Buscar cliente" />
          </label>
        </div>
      </div>
      {watchError && <p className="px-4 pb-3 text-xs" style={{ color: 'var(--bad)' }}>{watchError}</p>}
      {isLoading ? <p className="p-4 text-sm text-ink-3">Lendo os clientes…</p>
        : isError ? <p className="p-4 text-sm" style={{ color: 'var(--bad)' }}>{apiErrorMessage(error, 'Não foi possível ler os clientes.')}</p>
          : rows.length === 0 ? <p className="p-4 text-sm text-ink-3">{counts.all ? 'Nenhum cliente com esse filtro.' : 'Nenhum cliente cadastrado ou conectado neste concentrador.'}</p> : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-left text-xs text-ink-3" style={{ borderBottom: '1px solid var(--line)' }}>
                  <tr>
                    <th className="py-2 pl-4 w-8"><span className="sr-only">Avisar quedas</span></th>
                    {header('client', 'Cliente')}
                    <th className="py-2 px-3 font-medium">Situação</th>
                    {header('service', 'Serviço')}
                    {header('address', 'IP e origem')}
                    {header('time', 'Tempo')}
                    {header('download', 'Download', true)}
                    {header('upload', 'Upload', true)}
                    {header('used', 'Na sessão', true)}
                  </tr>
                </thead>
                <tbody>
                  {view.rows.map((c) => {
                    const state = stateOf(c);
                    return (
                      <tr key={keyOf(c)} className="hover:bg-surface-2" style={{ borderBottom: '1px solid var(--line-soft)' }}>
                        <td className="py-2 pl-4">
                          <button onClick={() => watch(c)} disabled={!canWatch} aria-pressed={c.watched}
                            title={c.watched ? 'Parar de avisar as quedas deste cliente' : 'Avisar as quedas deste cliente'}
                            aria-label={c.watched ? `Parar de avisar as quedas de ${c.name}` : `Avisar as quedas de ${c.name}`}
                            className="align-middle" style={{ color: c.watched ? 'var(--warn)' : 'var(--ink-4)' }}>
                            <Star className="w-4 h-4" fill={c.watched ? 'currentColor' : 'none'} />
                          </button>
                        </td>
                        <td className="py-2 px-3 max-w-60">
                          <button onClick={() => onOpen(c.name)} className="text-left text-ink font-medium hover:underline break-words">{c.name}</button>
                          {c.comment && <div className="text-xs text-ink-3 truncate" title={c.comment}>{c.comment}</div>}
                        </td>
                        <td className="py-2 px-3"><StateBadge state={state} /></td>
                        <td className="py-2 px-3 whitespace-nowrap text-ink-2">
                          {serviceName(c.service ?? c.user_service)}
                          {c.profile && <div className="text-xs text-ink-3">{c.profile}</div>}
                        </td>
                        <td className="py-2 px-3 font-mono text-xs text-ink-2 whitespace-nowrap">
                          {c.address ?? '—'}
                          <div className="text-ink-3">{c.caller_id ?? c.last_caller_id}</div>
                        </td>
                        <td className="py-2 px-3 text-ink-2 whitespace-nowrap">
                          {c.started_at ? since(c.started_at)
                            : c.offline_since ? `caiu há ${since(c.offline_since)}`
                              : c.last_logged_out ? <span title="Horário do roteador">saiu em {routerTime(c.last_logged_out)}</span> : 'nunca visto'}
                        </td>
                        <td className="py-2 px-3 text-right tabular-nums whitespace-nowrap text-ink-2">{c.download_bps === null ? '—' : bitRate(c.download_bps)}</td>
                        <td className="py-2 px-3 text-right tabular-nums whitespace-nowrap text-ink-2">{c.upload_bps === null ? '—' : bitRate(c.upload_bps)}</td>
                        <td className="py-2 px-3 pr-4 text-right tabular-nums whitespace-nowrap text-ink-2">
                          {c.interface ? volume((c.download_bytes ?? 0) + (c.upload_bytes ?? 0)) : '—'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
      {rows.length > PAGE_SIZES[0]! && <Pager view={view} total={rows.length} size={size} onPage={setPage} onSize={resize} />}
    </section>
  );
}

function useClients(deviceId: number) {
  return useQuery({ queryKey: ['ppp-clients', deviceId], queryFn: () => pppApi.clients(deviceId).then((r) => r.data), refetchInterval: REFRESH });
}

function useWatch(deviceId: number) {
  const qc = useQueryClient();
  const canWatch = useCanWrite();
  const m = useMutation({
    mutationFn: (c: PppClient) => pppApi.watch(deviceId, c.name, !c.watched),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ['ppp-clients', deviceId] }); void qc.invalidateQueries({ queryKey: ['ppp-concentrators'] }); },
  });
  return { watch: (c: PppClient) => m.mutate(c), canWatch: canWatch && !m.isPending, watchError: m.isError ? apiErrorMessage(m.error, 'Não foi possível salvar.') : '' };
}

function RecentDrops({ deviceId, onOpen }: { deviceId: number; onOpen: (name: string) => void }) {
  const { formatDateTime } = useDateTimeFormat();
  const { data, isError } = useQuery({
    queryKey: ['ppp-sessions', deviceId], queryFn: () => pppApi.sessions(deviceId).then((r) => r.data), refetchInterval: REFRESH,
  });
  return (
    <section className="card p-4">
      <h2 className="text-sm font-semibold text-ink">Últimas desconexões</h2>
      {isError ? <p className="mt-2 text-xs text-ink-3">Não foi possível ler as desconexões.</p>
        : !data?.length ? <p className="mt-2 text-xs text-ink-3">{data ? 'Nenhuma desde que o painel começou a ler este concentrador.' : 'Lendo…'}</p> : (
          <ul className="mt-2 max-h-64 overflow-y-auto pr-1">
            {data.map((s) => (
              <li key={s.id} className="py-1.5 flex items-baseline gap-3 text-xs" style={{ borderBottom: '1px solid var(--line-soft)' }}>
                <button onClick={() => onOpen(s.name)} className="text-ink font-medium hover:underline truncate text-left">{s.name || '(sem usuário)'}</button>
                <span className="text-ink-3 whitespace-nowrap ml-auto">ficou {lasted(new Date(s.ended_at).getTime() - new Date(s.started_at).getTime())}</span>
                <time dateTime={s.ended_at} className="text-ink-2 whitespace-nowrap">{formatDateTime(s.ended_at, { year: undefined })}</time>
              </li>
            ))}
          </ul>
        )}
    </section>
  );
}

function Concentrator({ c }: { c: PppConcentrator }) {
  const { formatDateTime } = useDateTimeFormat();
  const [range, setRange] = useState<PppRange>('24h');
  const [open, setOpen] = useState<string | null>(null);
  const history = useQuery({
    queryKey: ['ppp-history', c.device_id, range], queryFn: () => pppApi.history(c.device_id, range).then((r) => r.data), refetchInterval: 60_000,
  });
  const clients = useClients(c.device_id);
  const { watch, canWatch } = useWatch(c.device_id);
  const selected = open === null ? undefined : clients.data?.find((x) => x.name === open);
  const stale = isStale(c);
  const running = c.servers.filter((s) => s.enabled);

  return (
    <div className="space-y-4">
      {stale && (
        <div className="flex items-start gap-2 rounded-lg p-3 text-sm" style={{ background: 'var(--warn-bg)', color: 'var(--warn)' }}>
          <AlertTriangle className="w-4 h-4 mt-0.5 flex-shrink-0" />
          {c.sessions_read_at
            ? <span>Sem leitura nova deste concentrador desde {formatDateTime(c.sessions_read_at)}. O que aparece abaixo é daquele momento.</span>
            : <span>Concentrador encontrado. A primeira leitura das conexões chega em instantes.</span>}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-ink-3">
        <Link to={`/devices/${c.device_id}`} className="text-ink-2 font-medium hover:underline">{c.device_name} ({c.ip_address})</Link>
        <span>Servidores ativos: {running.length ? running.map((s) => `${serviceName(s.service)}${s.interface ? ` em ${s.interface}` : ''}`).join(', ') : 'nenhum'}</span>
        {!stale && c.sessions_read_at && <span>Lido às {formatDateTime(c.sessions_read_at, { year: undefined, month: undefined, day: undefined, second: '2-digit' })}</span>}
      </div>

      <RouterHealth deviceId={c.device_id} />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Tile name="Conectados" value={c.online.toLocaleString(LOCALE)} color="var(--good)" note={c.peak_24h === null ? undefined : `Pico em 24 h: ${c.peak_24h.toLocaleString(LOCALE)}`} />
        <Tile name="Desconectados" value={c.offline.toLocaleString(LOCALE)}
          note={`${c.registered.toLocaleString(LOCALE)} cadastrados, ${c.disabled.toLocaleString(LOCALE)} ${c.disabled === 1 ? 'desativado' : 'desativados'}`} />
        <Tile name="Desconexões em 24 h" value={c.drops_24h.toLocaleString(LOCALE)} note={c.watched_down ? `${c.watched_down} acompanhado(s) fora agora` : undefined} />
        <div className="card p-4 min-w-0">
          <div className="text-xs text-ink-3">Tráfego dos clientes</div>
          <div className="mt-1 text-sm font-semibold text-ink tabular-nums space-y-0.5">
            <div className="flex items-center gap-1.5"><ArrowDown className="w-3.5 h-3.5" style={{ color: 'var(--ppp-down)' }} aria-label="Download" />{c.download_bps === null ? '—' : bitRate(c.download_bps)}</div>
            <div className="flex items-center gap-1.5"><ArrowUp className="w-3.5 h-3.5" style={{ color: 'var(--ppp-up)' }} aria-label="Upload" />{c.upload_bps === null ? '—' : bitRate(c.upload_bps)}</div>
          </div>
        </div>
      </div>

      <div className="flex justify-end gap-1" role="group" aria-label="Período dos gráficos">
        {RANGES.map((r) => (
          <button key={r.id} onClick={() => setRange(r.id)} aria-pressed={range === r.id}
            className={clsx('px-2.5 py-1 rounded-lg text-xs font-medium', range === r.id ? 'bg-surface-3 text-ink' : 'text-ink-3 hover:text-ink')}>{r.name}</button>
        ))}
      </div>
      {history.isError ? <p className="card p-4 text-sm text-ink-3">Não foi possível ler o histórico.</p> : (
        <div className="grid lg:grid-cols-2 gap-4">
          <section className="card p-4">
            <h2 className="text-sm font-semibold text-ink mb-2">Clientes conectados</h2>
            <div className="h-56">{history.data && <OnlineChart points={history.data} />}</div>
          </section>
          <section className="card p-4">
            <h2 className="text-sm font-semibold text-ink mb-2">Tráfego dos clientes</h2>
            <div className="h-56">{history.data && <TrafficChart points={history.data.map((p) => ({ time: p.time, download: p.download_bps, upload: p.upload_bps }))} />}</div>
          </section>
        </div>
      )}

      <Clients deviceId={c.device_id} onOpen={setOpen} />
      <RecentDrops deviceId={c.device_id} onOpen={setOpen} />
      {selected && <ClientPanel deviceId={c.device_id} client={selected} canWatch={canWatch} onWatch={() => watch(selected)} onClose={() => setOpen(null)} />}
    </div>
  );
}

/** Routers that authenticate clients over PPPoE, L2TP and the other PPP services. It only reads. */
export default function PppConcentratorPage() {
  const [params, setParams] = useSearchParams();
  const { data, isLoading, isError, error } = useQuery({
    queryKey: ['ppp-concentrators'], queryFn: () => pppApi.concentrators().then((r) => r.data), refetchInterval: REFRESH,
  });
  const chosen = data?.find((c) => String(c.device_id) === params.get('device')) ?? data?.[0];

  return (
    <div className="p-4 md:p-6 space-y-4">
      <header className="flex flex-wrap items-center gap-3">
        <div className="mr-auto">
          <h1 className="text-xl font-semibold text-ink">Concentrador PPPoE</h1>
          <p className="text-sm text-ink-3">Clientes cadastrados e conectados por PPPoE, L2TP e outros serviços PPP.</p>
        </div>
        {data && data.length > 1 && chosen && (
          <select className="input text-sm !w-auto max-w-full" aria-label="Concentrador" value={chosen.device_id}
            onChange={(e) => setParams({ device: e.target.value }, { replace: true })}>
            {data.map((c) => <option key={c.device_id} value={c.device_id}>{`${c.device_name}: ${c.online} conectado${c.online === 1 ? '' : 's'}`}</option>)}
          </select>
        )}
      </header>
      {isLoading ? <p className="text-sm text-ink-3">Lendo os concentradores…</p>
        : isError ? <p className="card p-4 text-sm" style={{ color: 'var(--bad)' }}>{apiErrorMessage(error, 'Não foi possível ler os concentradores.')}</p>
          : chosen ? <Concentrator key={chosen.device_id} c={chosen} /> : (
            <div className="card p-8 text-center">
              <Users className="w-8 h-8 mx-auto text-ink-4" />
              <p className="mt-3 text-sm font-medium text-ink">Nenhum concentrador encontrado ainda</p>
              <p className="mt-1 text-sm text-ink-3 max-w-lg mx-auto">
                O painel reconhece sozinho os roteadores com servidor PPPoE, L2TP ou outro serviço PPP e com usuários cadastrados.
                Depois de adicionar o equipamento ou ligar o serviço nele, espere até 5 minutos.
              </p>
            </div>
          )}
    </div>
  );
}
