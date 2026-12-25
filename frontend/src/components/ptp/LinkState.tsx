import { STATE_NAMES, type LinkState } from '../../utils/ptp';

const COLORS: Record<LinkState, { color: string; background: string }> = {
  up: { color: 'var(--good)', background: 'var(--good-bg)' },
  weak: { color: 'var(--warn)', background: 'var(--warn-bg)' },
  down: { color: 'var(--bad)', background: 'var(--bad-bg)' },
  stale: { color: 'var(--ink-3)', background: 'var(--surface-3)' },
};

export default function LinkStateBadge({ state }: { state: LinkState }) {
  return <span className="inline-block px-2 py-0.5 rounded-full text-[11px] font-medium whitespace-nowrap" style={COLORS[state]}>{STATE_NAMES[state]}</span>;
}
