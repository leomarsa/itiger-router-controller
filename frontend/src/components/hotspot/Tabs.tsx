import { useEffect, useRef } from 'react';
import clsx from 'clsx';

export default function Tabs<T extends string>({ value, onChange, tabs }: { value: T; onChange: (tab: T) => void; tabs: [T, string][] }) {
  // On a phone they don't all fit: the open one comes into view.
  const open = useRef<HTMLButtonElement>(null);
  useEffect(() => { open.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }, [value]);
  return (
    <div className="flex overflow-x-auto border-b border-gray-200 dark:border-slate-700" role="tablist">
      {tabs.map(([key, name]) => (
        <button key={key} ref={value === key ? open : undefined} role="tab" aria-selected={value === key} onClick={() => onChange(key)}
          className={clsx('px-4 py-2.5 text-sm font-medium border-b-2 -mb-px whitespace-nowrap', value === key
            ? 'border-blue-600 text-blue-600 dark:text-blue-400' : 'border-transparent text-gray-500 dark:text-slate-400 hover:text-gray-700 dark:hover:text-slate-200')}>{name}</button>
      ))}
    </div>
  );
}
