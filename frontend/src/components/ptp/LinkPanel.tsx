import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useQuery } from '@tanstack/react-query';
import { Bell, BellOff, ChevronDown, RefreshCw, Trash2, X } from 'lucide-react';
import clsx from 'clsx';
import { ptpApi, type PtpLink, type PtpRange } from '../../services/api';
import { useDateTimeFormat } from '../../hooks/useDateTimeFormat';
import { lasted, since } from '../../utils/ppp';
import { chartRows, dbm, dropsWithin, endName, rate, rateTicks, SIDE_COLORS, SIDE_NAMES, STATE_NAMES, type LinkState } from '../../utils/ptp';
import LinkTitle from './LinkTitle';
import { LinkAntenna, LinkFacts } from './LinkEnd';
import LinkMiddle from './LinkMiddle';
import PtpChart from './PtpChart';

const RANGES: { id: PtpRange; name: string }[] = [
  { id: '1h', name: '1 h' }, { id: '6h', name: '6 h' }, { id: '24h', name: '24 h' }, { id: '7d', name: '7 dias' }, { id: '30d', name: '30 dias' },
];

const CHARTS = [
  { of: 'signal' as const, title: 'Sinal recebido', format: dbm, ticks: () => undefined },
  { of: 'tx_rate' as const, title: 'Taxa de envio', format: rate, ticks: rateTicks },
];

const DOTS: Record<LinkState, string> = { up: 'var(--good)', weak: 'var(--warn)', down: 'var(--bad)', stale: 'var(--ink-3)' };

/** One link, over the list: its two ends, signal and rate over time, and when it fell. */
export default function LinkPanel({ link, state, canChange, busy, error, refreshing, onRefresh, onRename, onWatch, onForget, onClose }: {
  link: PtpLink; state: LinkState; canChange: boolean; busy: boolean; error: string; refreshing: boolean; onRefresh: () => void; onRename: (nickname: string | null) => Promise<unknown>; onWatch: () => void; onForget: () => void; onClose: () => void;
}) {
  const { formatDateTime, formatTime } = useDateTimeFormat();
  const [range, setRange] = useState<PtpRange>('24h');
  const [asking, setAsking] = useState(false);
  const [listing, setListing] = useState(false);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  const history = useQuery({ queryKey: ['ptp-history', link.id, range], queryFn: () => ptpApi.history(link.id, range).then((r) => r.data), refetchInterval: 60_000 });
  const outages = useQuery({ queryKey: ['ptp-outages', link.id], queryFn: () => ptpApi.outages(link.id).then((r) => r.data), refetchInterval: 60_000 });
  const health = useQuery({ queryKey: ['ptp-health', link.id], queryFn: () => ptpApi.health(link.id).then((r) => r.data), refetchInterval: 30_000 });
  const down = history.data && outages.data ? dropsWithin(history.data, outages.data) : [];
  const read = Math.max(0, ...[link.ap, link.station].map((e) => (e.reading ? new Date(e.reading.at).getTime() : 0)));
  const lasting = link.changed_at && state !== 'stale' ? since(link.changed_at) : null;
  const names = { ap: endName(link.ap), station: endName(link.station) };

  return createPortal(
    <div className="fixed inset-0 z-[70] flex items-center justify-center sm:p-6" role="dialog" aria-modal="true" aria-label={`Enlace ${names.ap} e ${names.station}`}>
      <button className="absolute inset-0 bg-black/40 cursor-default" aria-label="Fechar" onClick={onClose} />
      <div className="relative w-full max-w-6xl max-sm:h-full max-h-full overflow-y-auto sm:rounded-2xl p-4 sm:p-6 space-y-6 shadow-xl" style={{ background: 'var(--surface)' }}>
        <header className="flex items-start gap-3">
          <div className="min-w-0 flex-1 flex flex-wrap items-center gap-x-5 gap-y-1">
            <LinkTitle link={link} onRename={canChange ? onRename : null} />
            <span className="inline-flex items-center gap-2 text-sm" style={{ color: state === 'up' ? 'var(--ink-2)' : DOTS[state] }}>
              <span className="w-2.5 h-2.5 rounded-full" style={{ background: DOTS[state] }} />
              {!lasting ? STATE_NAMES[state]
                : state === 'up' ? `No ar há ${lasting}`
                : state === 'weak' ? `Sinal baixo, no ar há ${lasting}`
                : `Fora do ar há ${lasting}`}
            </span>
          </div>
          <button onClick={onRefresh} disabled={refreshing} aria-label="Atualizar" className="p-1.5 -my-0.5 rounded-lg inline-flex items-center gap-2 text-xs text-ink-3 hover:bg-surface-3 whitespace-nowrap">
            <RefreshCw className={clsx('w-4 h-4', refreshing && 'animate-spin motion-reduce:animate-none')} />{read > 0 && <span className="max-sm:hidden">{`Lido às ${formatTime(read)}`}</span>}
          </button>
          <button onClick={onClose} aria-label="Fechar" className="p-1.5 -my-0.5 rounded-lg text-ink-3 hover:bg-surface-3"><X className="w-5 h-5" /></button>
        </header>

        <div className="rounded-2xl p-4 sm:p-6" style={{ background: 'color-mix(in srgb, var(--accent) 5%, var(--surface))' }}>
          <div className="grid grid-cols-2 md:grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-6 lg:gap-x-10 gap-y-5">
            <LinkAntenna side="ap" end={link.ap} />
            <div className="max-md:order-last max-md:col-span-2 min-w-0"><LinkMiddle link={link} state={state} /></div>
            <div className="max-md:justify-self-end"><LinkAntenna side="station" end={link.station} /></div>
          </div>
          <div className="mt-5 pt-5 border-t grid md:grid-cols-2 gap-x-12 gap-y-5" style={{ borderColor: 'var(--line)' }}>
            {(['ap', 'station'] as const).map((side) => <LinkFacts key={side} side={side} end={link[side]} named={!!link.nickname} health={health.data?.[side] ?? null} />)}
          </div>
          {health.isError && !health.data && <p className="mt-4 text-xs text-ink-3">Não foi possível ler a saúde dos equipamentos agora.</p>}
        </div>

        <section className="space-y-3">
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
            <h3 className="text-base font-semibold text-ink">Histórico</h3>
            <ul className="flex flex-wrap gap-x-4 text-xs text-ink-2 mr-auto">
              {(['ap', 'station'] as const).map((side) => <li key={side} className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full" style={{ background: SIDE_COLORS[side] }} />{SIDE_NAMES[side]}</li>)}
              {down.length > 0 && <li className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm opacity-40" style={{ background: 'var(--bad)' }} />Fora do ar</li>}
            </ul>
            <div className="flex gap-1" role="group" aria-label="Período dos gráficos">
              {RANGES.map((r) => (
                <button key={r.id} onClick={() => setRange(r.id)} aria-pressed={range === r.id}
                  className={clsx('px-2.5 py-1 rounded-lg text-xs font-medium', range !== r.id && 'text-ink-3 hover:text-ink')}
                  style={range === r.id ? { background: 'var(--accent-soft)', color: 'var(--accent)' } : undefined}>{r.name}</button>
              ))}
            </div>
          </div>
          {history.isError ? <p className="text-sm text-ink-3">Não foi possível ler o histórico.</p> : (
              <div className="grid md:grid-cols-2 gap-x-8 gap-y-5">
                {CHARTS.map((c) => {
                  const rows = history.data && chartRows(history.data, c.of, down);
                  return <div key={c.of} className="min-w-0">
                    <h4 className="text-sm font-semibold text-ink mb-3">{c.title}</h4>
                    <div className="h-52">{rows && <PtpChart rows={rows} down={down} format={c.format} ticks={c.ticks(rows)} syncId={`ptp-${link.id}`} />}</div>
                  </div>;
                })}
              </div>
          )}
        </section>

        <footer className="space-y-3">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-ink-2">
            {outages.isError ? <span className="mr-auto text-ink-3">Não foi possível ler as quedas.</span>
              : !outages.data?.length ? <span className="mr-auto text-ink-3">{outages.data ? `Nenhuma queda desde ${formatDateTime(link.first_seen_at)}` : ''}</span> : (
                <button onClick={() => setListing(!listing)} aria-expanded={listing} className="mr-auto inline-flex items-center gap-1 font-medium hover:text-ink">
                  Quedas do enlace ({outages.data.length})<ChevronDown className={clsx('w-3.5 h-3.5 transition-transform', listing && 'rotate-180')} />
                </button>
              )}
            {canChange && (
              <>
                <button onClick={onWatch} disabled={busy} className="inline-flex items-center gap-1.5 hover:text-ink disabled:opacity-50">
                  {link.watched ? <><Bell className="w-3.5 h-3.5" /> Alertas ligados</> : <><BellOff className="w-3.5 h-3.5" /> Alertas desligados</>}
                  <span className="font-medium" style={{ color: 'var(--accent)' }}>{link.watched ? 'Desligar' : 'Ligar'}</span>
                </button>
                <button onClick={() => setAsking(!asking)} aria-expanded={asking} className="inline-flex items-center gap-1.5 hover:text-ink"><Trash2 className="w-3.5 h-3.5" /> Tirar da lista</button>
              </>
            )}
          </div>
          {listing && !!outages.data?.length && (
            <ul className="card px-4 py-1 max-h-48 overflow-y-auto">
              {outages.data.map((o) => (
                <li key={o.id} className="py-2 flex justify-between gap-3 text-xs border-b last:border-b-0" style={{ borderColor: 'var(--line-soft)' }}>
                  <time dateTime={o.started_at} className="text-ink">{formatDateTime(o.started_at)}</time>
                  <span className="text-ink-2">{o.ended_at ? `durou ${lasted(new Date(o.ended_at).getTime() - new Date(o.started_at).getTime())}` : 'ainda fora'}</span>
                </li>
              ))}
            </ul>
          )}
          {canChange && asking && (
            <div className="card p-4 flex flex-wrap items-center gap-3">
              <p className="text-xs text-ink-2 flex-1 basis-60">Tirar este enlace da lista e apagar o histórico dele? Nada muda nos rádios. Se ele ainda estiver no ar, volta a aparecer.</p>
              <button onClick={() => setAsking(false)} className="btn-secondary text-xs py-1.5 px-3">Cancelar</button>
              <button onClick={onForget} disabled={busy} className="btn-danger text-xs py-1.5 px-3 disabled:opacity-50">Tirar da lista</button>
            </div>
          )}
          {error && <p className="text-xs" style={{ color: 'var(--bad)' }}>{error}</p>}
        </footer>
      </div>
    </div>,
    document.body,
  );
}
