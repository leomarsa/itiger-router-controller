import { STATE_NAMES, type ClientState } from '../../utils/ppp';

const COLORS: Record<ClientState, { color: string; background: string }> = {
  online: { color: 'var(--good)', background: 'var(--good-bg)' },
  offline: { color: 'var(--bad)', background: 'var(--bad-bg)' },
  disabled: { color: 'var(--ink-3)', background: 'var(--surface-3)' },
};

export default function StateBadge({ state }: { state: ClientState }) {
  return <span className="inline-block px-2 py-0.5 rounded-full text-[11px] font-medium whitespace-nowrap" style={COLORS[state]}>{STATE_NAMES[state]}</span>;
}
