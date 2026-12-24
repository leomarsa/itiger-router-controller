import clsx from 'clsx';
import type { AlertChannel } from '../../services/api';

/** The value to store after ticking or unticking one channel. All of them is null, so channels added later are included. */
export function toggleChannel(value: number[] | null, all: number[], id: number): number[] | null {
  const now = value === null ? all : value.filter((v) => all.includes(v));
  const next = now.includes(id) ? now.filter((v) => v !== id) : [...now, id];
  return all.every((v) => next.includes(v)) ? null : next;
}

/** Which channels (WhatsApp, email...) an alert is sent by. */
export default function RuleChannels({ channels, value, disabled, dimmed, onChange }: {
  channels: AlertChannel[]; value: number[] | null; disabled: boolean; dimmed: boolean; onChange: (value: number[] | null) => void;
}) {
  if (channels.length === 0) return <span className="text-xs text-gray-400 dark:text-slate-500">no channels yet</span>;
  const all = channels.map((c) => c.id);
  return (
    <div className={clsx('flex flex-wrap gap-1.5', dimmed && 'opacity-50')}>
      {channels.map((c) => {
        const on = value === null || value.includes(c.id);
        return (
          <button key={c.id} type="button" aria-pressed={on} disabled={disabled} onClick={() => onChange(toggleChannel(value, all, c.id))}
            title={c.enabled ? undefined : 'This channel is turned off'}
            className={clsx('text-xs px-2 py-1 rounded-md border transition-colors disabled:cursor-not-allowed',
              on ? 'bg-blue-100 dark:bg-blue-900/40 border-blue-300 dark:border-blue-700 text-blue-800 dark:text-blue-200'
                : 'border-gray-200 dark:border-slate-600 text-gray-400 dark:text-slate-500',
              !c.enabled && 'line-through')}>
            {c.name}
          </button>
        );
      })}
    </div>
  );
}
