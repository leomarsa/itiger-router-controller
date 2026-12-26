import clsx from 'clsx';
import type { PppRange } from '../../services/api';

const RANGES: { id: PppRange; name: string }[] = [
  { id: '1h', name: '1 h' }, { id: '6h', name: '6 h' }, { id: '24h', name: '24 h' }, { id: '7d', name: '7 dias' }, { id: '30d', name: '30 dias' },
];

/** The period the charts below it show. */
export default function RangePicker({ range, onChange }: { range: PppRange; onChange: (range: PppRange) => void }) {
  return (
    <div className="flex justify-end gap-1" role="group" aria-label="Período dos gráficos">
      {RANGES.map((r) => (
        <button key={r.id} onClick={() => onChange(r.id)} aria-pressed={range === r.id}
          className={clsx('px-2.5 py-1 rounded-lg text-xs font-medium', range === r.id ? 'bg-surface-3 text-ink' : 'text-ink-3 hover:text-ink')}>{r.name}</button>
      ))}
    </div>
  );
}
