import { ArrowLeftRight, TriangleAlert, X } from 'lucide-react';
import clsx from 'clsx';
import type { PtpLink } from '../../services/api';
import { distance, rateParts, SIDE_COLORS, SIDE_TEXT, STATE_NAMES, type LinkState } from '../../utils/ptp';

/** The line between the antennas: moving while the link is up, in the colour of its state otherwise. */
const LINE: Record<LinkState, string> = { up: 'var(--ink-3)', weak: 'var(--warn)', down: 'var(--bad)', stale: 'var(--ink-4)' };

function Half({ state, back }: { state: LinkState; back?: boolean }) {
  const moving = state === 'up' || state === 'weak';
  return (
    <svg className="flex-1 min-w-0 h-2" aria-hidden="true">
      <line x1="0" x2="100%" y1="4" y2="4" stroke={LINE[state]} strokeWidth="1.5" strokeLinecap="round" strokeDasharray={state === 'down' ? '2 12' : '4 6'}
        className={clsx(moving && 'ptp-flow', back && 'ptp-flow-back')} />
    </svg>
  );
}

/** Between the two antennas: how fast each one transmits, and whether they hear each other. */
export default function LinkMiddle({ link, state }: { link: PtpLink; state: LinkState }) {
  const Icon = state === 'down' ? X : state === 'up' ? ArrowLeftRight : TriangleAlert;
  const { ap, station, unit } = rateParts(link.ap.reading?.tx_rate_mbps ?? null, link.station.reading?.tx_rate_mbps ?? null);
  const far = distance(link.ap.reading?.distance_m ?? link.station.reading?.distance_m);
  const note = [link.ssid && `SSID ${link.ssid}`, far].filter(Boolean).join(' · ');
  return (
    <div className="min-w-0 text-center">
      {state === 'up' || state === 'weak' ? (
        <>
          <div className="text-xs text-ink-3" title="Negociada pelo rádio, não é o tráfego.">Taxa de envio</div>
          <div className="mt-0.5 flex items-center justify-center gap-2 text-xl lg:text-2xl font-semibold tracking-tight tabular-nums whitespace-nowrap">
            <span style={{ color: SIDE_TEXT.ap }}>{ap}</span><ArrowLeftRight className="w-4 h-4 text-ink-3" aria-hidden="true" /><span style={{ color: SIDE_TEXT.station }}>{station}</span>
            {unit && <span className="text-base text-ink">{unit}</span>}
          </div>
        </>
      ) : <div className="text-xl lg:text-2xl font-semibold tracking-tight" style={{ color: LINE[state] }}>{STATE_NAMES[state]}</div>}
      <div className="mt-3 flex items-center gap-2" style={{ color: LINE[state] }}>
        <span className="w-2.5 h-2.5 rounded-full flex-shrink-0" style={{ background: SIDE_COLORS.ap }} />
        <Half state={state} />
        <Icon className="w-5 h-5 flex-shrink-0" role="img" aria-label={STATE_NAMES[state]} />
        <Half state={state} back />
        <span className="w-2.5 h-2.5 rounded-full flex-shrink-0" style={{ background: SIDE_COLORS.station }} />
      </div>
      {note && <div className="mt-2 text-xs text-ink-3 break-words">{note}</div>}
    </div>
  );
}
