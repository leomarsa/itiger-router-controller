import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, BellOff, RadioTower, Search } from 'lucide-react';
import clsx from 'clsx';
import { ptpApi, type PtpEnd, type PtpLink } from '../services/api';
import { useCanWrite } from '../hooks/useCanWrite';
import { apiErrorMessage } from '../utils/apiError';
import { since } from '../utils/ppp';
import { dbm, endName, listLinks, rate, signalLoss, stateOf, STATE_NAMES, WEAK_DB, type LinkState } from '../utils/ptp';
import LinkStateBadge from '../components/ptp/LinkState';
import LinkPanel from '../components/ptp/LinkPanel';
import { LOCALE } from '../i18n/language';

/** The radios are read once a minute. An open link is followed more closely. */
const REFRESH = 30_000;
const REFRESH_OPEN = 10_000;
const STATES: LinkState[] = ['up', 'weak', 'down', 'stale'];
const COLORS: Partial<Record<LinkState, string>> = { up: 'var(--good)', weak: 'var(--warn)', down: 'var(--bad)' };

/** An end's signal, marked when it is well below its usual one. */
function Signal({ end }: { end: PtpEnd }) {
  const loss = signalLoss(end);
  return (
    <td className="py-2 px-3 text-right tabular-nums whitespace-nowrap text-ink-2">
      {dbm(end.reading?.connected ? end.reading.signal_dbm : null)}
      {loss !== null && loss >= WEAK_DB && <div className="text-xs" style={{ color: 'var(--warn)' }}>{`${loss} dB pior`}</div>}
    </td>
  );
}

const End = ({ end }: { end: PtpEnd }) => (
  <>
    <span className="font-medium text-ink break-words">{endName(end)}</span>
    <span className="block text-xs text-ink-3">{[end.radio, end.reading?.mode].filter(Boolean).join(' · ')}</span>
  </>
);

function Links({ links, onOpen }: { links: PtpLink[]; onOpen: (id: number) => void }) {
  const [state, setState] = useState<LinkState | 'all'>('all');
  const [search, setSearch] = useState('');
  const rows = useMemo(() => listLinks(links, state, search), [links, state, search]);
  const named = links.some((l) => l.nickname);
  const count = (s: LinkState) => links.filter((l) => stateOf(l) === s).length;
  return (
    <>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {STATES.map((s) => (
          <button key={s} onClick={() => setState(state === s ? 'all' : s)} aria-pressed={state === s} className={clsx('card p-4 text-left min-w-0', state === s && 'ring-2 ring-blue-500')}>
            <div className="text-xs text-ink-3">{STATE_NAMES[s]}</div>
            <div className="mt-1 text-xl font-semibold text-ink tabular-nums" style={count(s) ? { color: COLORS[s] } : undefined}>{count(s).toLocaleString(LOCALE)}</div>
          </button>
        ))}
      </div>
      <section className="card">
        <div className="p-4 flex flex-wrap items-center gap-3">
          <h2 className="text-sm font-semibold text-ink mr-auto">{state === 'all' ? 'Todos os enlaces' : STATE_NAMES[state]}</h2>
          <label className="relative w-full sm:w-72">
            <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-3" />
            <input className="input text-xs py-1.5 !pl-8" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar por nome, apelido, SSID ou MAC" aria-label="Buscar enlace" />
          </label>
        </div>
        {rows.length === 0 ? <p className="p-4 pt-0 text-sm text-ink-3">Nenhum enlace com esse filtro.</p> : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-ink-3" style={{ borderBottom: '1px solid var(--line)' }}>
                <tr>
                  <th className="py-2 pl-4 pr-3 font-medium">Situação</th>
                  {named && <th className="py-2 px-3 font-medium">Apelido</th>}
                  <th className="py-2 px-3 font-medium">AP</th>
                  <th className="py-2 px-3 font-medium">Station</th>
                  <th className="py-2 px-3 font-medium text-right">Sinal no AP</th>
                  <th className="py-2 px-3 font-medium text-right">Sinal no Station</th>
                  <th className="py-2 px-3 font-medium text-right">Taxa AP / Station</th>
                  <th className="py-2 px-3 pr-4 font-medium text-right">Quedas em 24 h</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(({ link: l, state: s }) => (
                  <tr key={l.id} onClick={() => onOpen(l.id)} className="hover:bg-surface-2 cursor-pointer" style={{ borderBottom: '1px solid var(--line-soft)' }}>
                    <td className="py-2 pl-4 pr-3 whitespace-nowrap">
                      <span className="inline-flex items-center gap-1.5"><LinkStateBadge state={s} />
                        {!l.watched && <BellOff className="w-3.5 h-3.5 text-ink-3" aria-label="Alertas desligados" />}</span>
                      {l.changed_at && s !== 'stale' && <div className="mt-0.5 text-xs text-ink-3">{s === 'weak' ? `no ar há ${since(l.changed_at)}` : `há ${since(l.changed_at)}`}</div>}
                    </td>
                    {named && <td className="py-2 px-3 max-w-56 font-medium text-ink break-words">{l.nickname}</td>}
                    <td className="py-2 px-3 max-w-56">
                      <button onClick={(e) => { e.stopPropagation(); onOpen(l.id); }} className="text-left hover:underline"><End end={l.ap} /></button>
                    </td>
                    <td className="py-2 px-3 max-w-56"><End end={l.station} /></td>
                    <Signal end={l.ap} />
                    <Signal end={l.station} />
                    <td className="py-2 px-3 text-right tabular-nums whitespace-nowrap text-ink-2">{`${rate(l.ap.reading?.tx_rate_mbps)} / ${rate(l.station.reading?.tx_rate_mbps)}`}</td>
                    <td className="py-2 px-3 pr-4 text-right tabular-nums text-ink-2">{l.outages_24h}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}

/** Point-to-point radio links: an access point and its station, seen from both ends. It only reads the radios. */
export default function PtpLinksPage() {
  const [params, setParams] = useSearchParams();
  const qc = useQueryClient();
  const canWrite = useCanWrite();
  const { data, isLoading, isError, error, isFetching } = useQuery({ queryKey: ['ptp-links'], queryFn: () => ptpApi.links().then((r) => r.data), refetchInterval: params.has('link') ? REFRESH_OPEN : REFRESH });
  // How long ago each end was read, and whether that is still now, move on between readings.
  const [, tick] = useState(0);
  useEffect(() => { const timer = setInterval(() => tick((n) => n + 1), 5000); return () => clearInterval(timer); }, []);
  const open = (id: number | null) => { change.reset(); setParams(id === null ? {} : { link: String(id) }, { replace: true }); };
  const change = useMutation({
    mutationFn: async ({ link, to, nickname = null }: { link: PtpLink; to: 'watch' | 'forget' | 'rename'; nickname?: string | null }) => {
      await (to === 'forget' ? ptpApi.forget(link.id) : to === 'rename' ? ptpApi.rename(link.id, nickname) : ptpApi.watch(link.id, !link.watched));
    },
    onSuccess: (_r, { to }) => { if (to === 'forget') open(null); return qc.invalidateQueries({ queryKey: ['ptp-links'] }); },
  });
  const selected = data?.links.find((l) => String(l.id) === params.get('link'));

  return (
    <div className="p-4 md:p-6 space-y-4">
      <header>
        <h1 className="text-xl font-semibold text-ink">Enlaces PtP</h1>
        <p className="text-sm text-ink-3">Rádios ponto a ponto: o lado AP, o lado Station, o sinal de cada um e as quedas.</p>
      </header>
      {data?.problems.map((p) => (
        <div key={p.device_id} className="flex items-start gap-2 rounded-lg p-3 text-sm" style={{ background: 'var(--warn-bg)', color: 'var(--warn)' }}>
          <AlertTriangle className="w-4 h-4 mt-0.5 flex-shrink-0" />
          <span>Não foi possível ler o rádio {p.problem} de <Link to={`/devices/${p.device_id}`} className="font-medium underline">{p.device_name}</Link>. Confira se o usuário do painel nesse equipamento tem as permissões read, api e test.</span>
        </div>
      ))}
      {isLoading ? <p className="text-sm text-ink-3">Lendo os enlaces…</p>
        : isError ? <p className="card p-4 text-sm" style={{ color: 'var(--bad)' }}>{apiErrorMessage(error, 'Não foi possível ler os enlaces.')}</p>
          : data?.links.length ? <Links links={data.links} onOpen={open} /> : (
            <div className="card p-8 text-center">
              <RadioTower className="w-8 h-8 mx-auto text-ink-4" />
              <p className="mt-3 text-sm font-medium text-ink">Nenhum enlace encontrado ainda</p>
              <p className="mt-1 text-sm text-ink-3 max-w-lg mx-auto">
                O painel reconhece sozinho os rádios em modo Station e o AP de cada um. Adicione os dois lados do enlace em Equipamentos e, ao editar cada um, escolha o tipo Rádios (PTP / PtMP / CPE). Eles aparecem aqui em poucos minutos.
              </p>
            </div>
          )}
      {selected && (
        <LinkPanel key={selected.id} link={selected} state={stateOf(selected)} canChange={canWrite && !selected.ap.other_site && !selected.station.other_site}
          busy={change.isPending} error={change.isError ? apiErrorMessage(change.error, 'Não foi possível salvar.') : ''}
          refreshing={isFetching} onRefresh={() => { for (const key of ['ptp-links', 'ptp-history', 'ptp-outages']) void qc.invalidateQueries({ queryKey: [key] }); }}
          onRename={(nickname) => change.mutateAsync({ link: selected, to: 'rename', nickname })}
          onWatch={() => change.mutate({ link: selected, to: 'watch' })} onForget={() => change.mutate({ link: selected, to: 'forget' })} onClose={() => open(null)} />
      )}
    </div>
  );
}
