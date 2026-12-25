import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Bell, BellOff, Crosshair, Trash2, X } from 'lucide-react';
import clsx from 'clsx';
import { ptpApi, type PtpEnd, type PtpLink, type PtpRange } from '../../services/api';
import { useDateTimeFormat } from '../../hooks/useDateTimeFormat';
import { lasted, since } from '../../utils/ppp';
import { chartRows, dbm, distance, endName, packageName, rate, signalLoss, type LinkState } from '../../utils/ptp';
import LinkStateBadge from './LinkState';
import PtpChart from './PtpChart';

const RANGES: { id: PtpRange; name: string }[] = [
  { id: '1h', name: '1 h' }, { id: '6h', name: '6 h' }, { id: '24h', name: '24 h' }, { id: '7d', name: '7 dias' }, { id: '30d', name: '30 dias' },
];

/** Compared with the usual of the last week, which is what says whether an end is worse. */
function usualNote(e: PtpEnd): string {
  const loss = signalLoss(e);
  if (e.usual?.signal == null) return 'O normal deste lado aparece depois de algumas horas de leitura.';
  if (loss === null) return `Normal: ${dbm(e.usual.signal)}`;
  return `Normal: ${dbm(e.usual.signal)} (${Math.abs(loss) < 1 ? 'igual' : loss > 0 ? `${loss} dB pior` : `${-loss} dB melhor`})`;
}

function End({ role, end }: { role: 'AP' | 'Station'; end: PtpEnd }) {
  const { formatDateTime } = useDateTimeFormat();
  const r = end.reading;
  const percent = (n: number | null | undefined) => (n == null ? null : `${Math.round(n)}%`);
  const facts: [string, string | null][] = r?.connected ? [
    ['Sinal recebido', dbm(r.signal_dbm)], ['SNR', r.snr_db === null ? null : `${Math.round(r.snr_db)} dB`],
    ['CCQ de envio', percent(r.tx_ccq)], ['CCQ de recepção', percent(r.rx_ccq)],
    ['Taxa de envio', rate(r.tx_rate_mbps)], ['Taxa de recepção', rate(r.rx_rate_mbps)],
    ['Qualidade', percent(r.signal_quality)], ['Distância', distance(r.distance_m)],
  ] : [];
  return (
    <section className="card-subtle p-3 min-w-0">
      <div className="text-xs text-ink-3">{role}</div>
      {end.device_id !== null
        ? <Link to={`/devices/${end.device_id}`} className="text-sm font-semibold text-ink hover:underline break-words">{endName(end)}</Link>
        : <div className="text-sm font-semibold text-ink break-words">{endName(end)}</div>}
      <div className="mt-0.5 text-xs text-ink-3 break-words">{[end.model, end.radio, r?.mode, packageName(r?.package)].filter(Boolean).join(' · ')}</div>
      {end.other_site ? <p className="mt-2 text-xs text-ink-3">Seu usuário não tem acesso ao site deste lado.</p>
        : end.device_id === null ? <p className="mt-2 text-xs text-ink-3">Este rádio não está no painel. Adicione o equipamento para ver os dois lados do enlace.</p>
          : !r ? <p className="mt-2 text-xs text-ink-3">Ainda sem leitura deste lado.</p> : (
            <>
              {facts.length > 0 && (
                <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-2 text-sm">
                  {facts.filter(([, v]) => v !== null && v !== '—').map(([k, v]) => <div key={k}><dt className="text-xs text-ink-3">{k}</dt><dd className="text-ink tabular-nums">{v}</dd></div>)}
                </dl>
              )}
              {r.connected ? <p className="mt-2 text-xs text-ink-3">{usualNote(end)}</p> : <p className="mt-2 text-xs" style={{ color: 'var(--bad)' }}>Não ouve o outro lado.</p>}
              <p className="mt-1 text-xs text-ink-3">Lido em {formatDateTime(r.at, { year: undefined })}</p>
              {end.can_align && (
                <Link to={`/devices/${end.device_id}?tab=alignment`} className="mt-2 inline-flex items-center gap-1.5 text-xs text-ink-2 hover:underline">
                  <Crosshair className="w-3.5 h-3.5" /> Alinhar antena
                </Link>
              )}
            </>
          )}
    </section>
  );
}

/** One link, beside the list: its two ends, signal and rate over time, and when it fell. */
export default function LinkPanel({ link, state, canChange, busy, error, onWatch, onForget, onClose }: {
  link: PtpLink; state: LinkState; canChange: boolean; busy: boolean; error: string; onWatch: () => void; onForget: () => void; onClose: () => void;
}) {
  const { formatDateTime } = useDateTimeFormat();
  const [range, setRange] = useState<PtpRange>('24h');
  const [asking, setAsking] = useState(false);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  const history = useQuery({ queryKey: ['ptp-history', link.id, range], queryFn: () => ptpApi.history(link.id, range).then((r) => r.data), refetchInterval: 60_000 });
  const outages = useQuery({ queryKey: ['ptp-outages', link.id], queryFn: () => ptpApi.outages(link.id).then((r) => r.data), refetchInterval: 60_000 });
  const names = { ap: endName(link.ap), station: endName(link.station) };

  return createPortal(
    <div className="fixed inset-0 z-40 flex justify-end" role="dialog" aria-modal="true" aria-label={`Enlace ${names.ap} e ${names.station}`}>
      <button className="absolute inset-0 bg-black/40 cursor-default" aria-label="Fechar" onClick={onClose} />
      <aside className="relative w-full max-w-2xl h-full overflow-y-auto p-5 space-y-5 shadow-xl" style={{ background: 'var(--surface)' }}>
        <header className="flex items-start gap-3">
          <div className="min-w-0 flex-1">
            <h2 className="text-lg font-semibold text-ink break-words">{names.ap} ↔ {names.station}</h2>
            <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-ink-3">
              <LinkStateBadge state={state} />
              {link.changed_at && state !== 'stale' && <span>{state === 'weak' ? `no ar há ${since(link.changed_at)}` : `há ${since(link.changed_at)}`}</span>}
              {link.ssid && <span>SSID {link.ssid}</span>}
            </div>
          </div>
          <button onClick={onClose} aria-label="Fechar" className="p-1.5 rounded-lg text-ink-3 hover:bg-surface-3"><X className="w-5 h-5" /></button>
        </header>

        <div className="grid sm:grid-cols-2 gap-3"><End role="AP" end={link.ap} /><End role="Station" end={link.station} /></div>

        <div className="flex justify-end gap-1" role="group" aria-label="Período dos gráficos">
          {RANGES.map((r) => (
            <button key={r.id} onClick={() => setRange(r.id)} aria-pressed={range === r.id}
              className={clsx('px-2.5 py-1 rounded-lg text-xs font-medium', range === r.id ? 'bg-surface-3 text-ink' : 'text-ink-3 hover:text-ink')}>{r.name}</button>
          ))}
        </div>
        {history.isError ? <p className="text-sm text-ink-3">Não foi possível ler o histórico.</p> : (
          <>
            <section>
              <h3 className="text-sm font-semibold text-ink mb-2">Sinal recebido em cada lado</h3>
              <div className="h-52">{history.data && <PtpChart rows={chartRows(history.data, 'signal')} {...names} format={dbm} />}</div>
            </section>
            <section>
              <h3 className="text-sm font-semibold text-ink mb-2">Taxa de envio de cada lado</h3>
              <div className="h-52">{history.data && <PtpChart rows={chartRows(history.data, 'tx_rate')} {...names} format={rate} />}</div>
              <p className="mt-1 text-xs text-ink-3">É a taxa negociada pelo rádio, não o tráfego. Ela pode cair quando o enlace está parado.</p>
            </section>
          </>
        )}

        <section>
          <h3 className="text-sm font-semibold text-ink mb-2">Quedas do enlace</h3>
          {outages.isError ? <p className="text-xs text-ink-3">Não foi possível ler as quedas.</p>
            : !outages.data ? <p className="text-xs text-ink-3">Lendo…</p>
              : outages.data.length === 0 ? <p className="text-xs text-ink-3">Nenhuma desde {formatDateTime(link.first_seen_at)}.</p> : (
                <ul>
                  {outages.data.map((o) => (
                    <li key={o.id} className="py-1.5 flex justify-between gap-3 text-xs" style={{ borderBottom: '1px solid var(--line-soft)' }}>
                      <time dateTime={o.started_at} className="text-ink">{formatDateTime(o.started_at)}</time>
                      <span className="text-ink-2">{o.ended_at ? `durou ${lasted(new Date(o.ended_at).getTime() - new Date(o.started_at).getTime())}` : 'ainda fora'}</span>
                    </li>
                  ))}
                </ul>
              )}
        </section>

        {canChange && (
          <div className="card-subtle p-3 flex flex-wrap items-center gap-3">
            {asking ? (
              <>
                <p className="text-xs text-ink-2 flex-1 basis-60">Tirar este enlace da lista e apagar o histórico dele? Nada muda nos rádios. Se ele ainda estiver no ar, volta a aparecer.</p>
                <button onClick={() => setAsking(false)} className="btn-secondary text-xs py-1.5 px-3">Cancelar</button>
                <button onClick={onForget} disabled={busy} className="btn-danger text-xs py-1.5 px-3 disabled:opacity-50">Tirar da lista</button>
              </>
            ) : (
              <>
                <p className="text-xs text-ink-2 flex-1 basis-60">{link.watched ? 'Os alertas deste enlace estão ligados.' : 'Os alertas deste enlace estão desligados.'}</p>
                <button onClick={onWatch} disabled={busy} className="btn-secondary text-xs py-1.5 px-3 inline-flex items-center gap-1.5 disabled:opacity-50">
                  {link.watched ? <><BellOff className="w-3.5 h-3.5" /> Desligar alertas</> : <><Bell className="w-3.5 h-3.5" /> Ligar alertas</>}
                </button>
                <button onClick={() => setAsking(true)} className="btn-secondary text-xs py-1.5 px-3 inline-flex items-center gap-1.5"><Trash2 className="w-3.5 h-3.5" /> Tirar da lista</button>
              </>
            )}
            {error && <p className="w-full text-xs" style={{ color: 'var(--bad)' }}>{error}</p>}
          </div>
        )}
      </aside>
    </div>,
    document.body,
  );
}
