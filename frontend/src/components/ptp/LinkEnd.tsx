import clsx from 'clsx';
import { Link } from 'react-router-dom';
import { ArrowDown, ArrowUp, Crosshair, Equal, RadioTower, TriangleAlert } from 'lucide-react';
import type { PppHealth, PtpEnd } from '../../services/api';
import { lasted, secondsSince } from '../../utils/ppp';
import { dbm, endName, gaugeOf, healthFacts, isFresh, packageName, percent, rate, SIDE_COLORS, SIDE_NAMES, SIDE_TEXT, signalLoss, WEAK_DB, type Side } from '../../utils/ptp';

/** The registered name of an end, leading to its device when there is one. */
export const EndLink = ({ end, className }: { end: PtpEnd; className?: string }) => (end.device_id === null
  ? <span className={className}>{endName(end)}</span> : <Link to={`/devices/${end.device_id}`} className={clsx(className, 'hover:underline')}>{endName(end)}</Link>);

/** Compared with the usual of the last week, which is what says whether an end is worse. */
function Compared({ end }: { end: PtpEnd }) {
  const loss = signalLoss(end);
  if (loss === null) return null;
  const full = `${loss === 0 ? 'Igual ao normal' : loss > 0 ? `${loss} dB abaixo do normal` : `${-loss} dB acima do normal`} (${dbm(end.usual!.signal)})`;
  const weak = loss >= WEAK_DB;
  const Icon = weak ? TriangleAlert : loss > 0 ? ArrowDown : loss < 0 ? ArrowUp : Equal;
  return (
    <div className="mt-1 inline-flex items-center gap-1 text-sm font-medium whitespace-nowrap" style={{ color: weak ? 'var(--warn)' : loss < 0 ? 'var(--good)' : 'var(--ink-3)' }} title={full}>
      <Icon className="w-4 h-4 flex-shrink-0" aria-hidden="true" />
      <span aria-hidden="true">{loss === 0 ? 'normal' : weak ? `${loss} dB abaixo` : `${Math.abs(loss)} dB`}</span><span className="sr-only">{full}</span>
    </div>
  );
}

const R = 44;
const ROUND = 2 * Math.PI * R;

/** What is best known of how well this end receives, as a ring. */
function Ring({ side, end }: { side: Side; end: PtpEnd }) {
  const g = gaugeOf(end);
  return (
    <div className="relative w-24 h-24 lg:w-32 lg:h-32 flex-shrink-0">
      <svg viewBox="0 0 100 100" className="w-full h-full -rotate-90" aria-hidden="true">
        <circle cx="50" cy="50" r={R} fill="none" strokeWidth="7" stroke="var(--surface-3)" />
        {g && g.level > 0 && (
          <circle cx="50" cy="50" r={R} fill="none" strokeWidth="7" strokeLinecap={g.level < 99 ? 'round' : 'butt'} stroke={SIDE_COLORS[side]}
            strokeDasharray={ROUND} strokeDashoffset={ROUND * (1 - g.level / 100)} className="transition-[stroke-dashoffset] duration-700 motion-reduce:transition-none" />
        )}
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-xl lg:text-2xl font-semibold tracking-tight tabular-nums text-ink">{g?.value ?? '—'}</span>
        {g && <span className="text-[11px] lg:text-xs text-ink-3">{g.name}</span>}
      </div>
    </div>
  );
}

/** One antenna of the link: its ring, and the signal it receives. The Station mirrors the AP. */
export function LinkAntenna({ side, end }: { side: Side; end: PtpEnd }) {
  const right = side === 'station';
  const r = end.reading;
  return (
    <div className={clsx('flex items-center gap-3 lg:gap-5 min-w-0 max-sm:flex-col max-sm:text-center', right && 'sm:flex-row-reverse', r && !isFresh(end) && 'opacity-60')}>
      <Ring side={side} end={end} />
      <div className="min-w-0">
        <div className="inline-flex items-center gap-1.5 text-sm font-semibold" style={{ color: SIDE_TEXT[side] }}><RadioTower className="w-4 h-4" aria-hidden="true" />{SIDE_NAMES[side]}</div>
        <div className="mt-0.5 text-xl lg:text-2xl font-semibold tracking-tight tabular-nums whitespace-nowrap" style={{ color: r && !r.connected ? 'var(--bad)' : 'var(--ink)' }}>
          {r && !r.connected ? 'Sem sinal' : dbm(r?.signal_dbm)}
        </div>
        <Compared end={end} />
      </div>
    </div>
  );
}

/** How the radio itself is: only what it reports. The first of each row has no line before it. */
function Health({ of }: { of: PppHealth }) {
  const facts = healthFacts(of);
  return (
    <div className="mt-4 pt-4 border-t" style={{ borderColor: 'var(--line)' }}>
      <h4 className="text-xs font-semibold text-ink-2">Saúde do equipamento</h4>
      {facts.length === 0 ? <p className="mt-2 text-xs text-ink-3">Sem leitura recente.</p> : (
        <div className="mt-2 overflow-hidden">
          <dl className="-ml-[13px] grid grid-cols-3 lg:grid-cols-[repeat(5,auto)] gap-y-3">
            {facts.map((f) => (
              <div key={f.of} className="min-w-0 px-3 border-l" style={{ borderColor: 'var(--line)' }}>
                <dt className="text-xs text-ink-3">{f.name}</dt>
                <dd className="mt-0.5 text-sm font-semibold tabular-nums whitespace-nowrap inline-flex items-center gap-1" style={{ color: f.high ? 'var(--warn)' : 'var(--ink)' }}>
                  {f.value}{f.high && <TriangleAlert className="w-3.5 h-3.5" role="img" aria-label="Alta" />}
                </dd>
              </div>
            ))}
          </dl>
        </div>
      )}
    </div>
  );
}

/** The rest of what one end says, and why it says nothing when it doesn't. */
export function LinkFacts({ side, end, named, health }: { side: Side; end: PtpEnd; named: boolean; health: PppHealth | null }) {
  const r = end.reading;
  const gauge = gaugeOf(end)?.of;
  const missing = end.other_site ? 'Seu usuário não tem acesso ao site deste lado.'
    : end.device_id === null ? 'Este rádio não está no painel. Adicione o equipamento para ver os dois lados do enlace.'
      : !r ? 'Ainda sem leitura deste lado.' : !r.connected ? 'Não ouve o outro lado.' : null;
  const facts = !r?.connected ? [] : [
    { of: 'snr', name: 'SNR', value: r.snr_db === null ? null : `${Math.round(r.snr_db)} dB` },
    { of: 'rx_ccq', name: 'CCQ RX', value: percent(r.rx_ccq) },
    { of: 'tx_ccq', name: 'CCQ TX', value: percent(r.tx_ccq) },
    { of: 'signal_quality', name: 'Qualidade', value: percent(r.signal_quality) },
    { of: 'rx_rate', name: 'Taxa RX', value: r.rx_rate_mbps === null ? null : rate(r.rx_rate_mbps) },
  ].filter((f) => f.value !== null && f.of !== gauge);
  return (
    <section className="min-w-0" aria-label={SIDE_NAMES[side]}>
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          {named && <EndLink end={end} className="block text-sm font-semibold text-ink break-words" />}
          <div className="truncate text-xs text-ink-3" title={[r?.mode, packageName(r?.package)].filter(Boolean).join(' · ') || undefined}>
            <span className="inline-block w-2 h-2 rounded-full mr-1.5" style={{ background: SIDE_COLORS[side] }} aria-hidden="true" />{[end.model, end.radio].filter(Boolean).join(' · ') || SIDE_NAMES[side]}
          </div>
        </div>
        {end.can_align && (
          <Link to={`/devices/${end.device_id}?tab=alignment`} className="inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap hover:underline" style={{ color: 'var(--accent)' }}>
            <Crosshair className="w-4 h-4" aria-hidden="true" /> Alinhar antena
          </Link>
        )}
      </div>
      {r && !isFresh(end) && <p className="mt-2 text-xs font-medium" style={{ color: 'var(--warn)' }}>{`Sem leitura há ${lasted(secondsSince(r.at) * 1000)}`}</p>}
      {missing && <p className="mt-2 text-xs text-ink-3">{missing}</p>}
      {facts.length > 0 && (
        <dl className="mt-3 flex">
          {facts.map((f) => (
            <div key={f.of} className="flex-1 min-w-0 pl-4 first:pl-0 border-l first:border-l-0" style={{ borderColor: 'var(--line)' }}>
              <dt className="text-xs text-ink-3">{f.name}</dt><dd className="mt-0.5 font-semibold text-ink tabular-nums whitespace-nowrap">{f.value}</dd>
            </div>
          ))}
        </dl>
      )}
      {health && <Health of={health} />}
    </section>
  );
}
