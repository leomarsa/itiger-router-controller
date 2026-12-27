/** One number at the top of a tab, with what it means. */
export const Total = ({ name, value, note }: { name: string; value: string; note: string }) => (
  <div className="card p-4">
    <p className="text-sm text-gray-500 dark:text-slate-400">{name}</p>
    <p className="text-2xl font-bold tabular-nums text-gray-900 dark:text-white">{value}</p>
    <p className="text-xs text-gray-500 dark:text-slate-400">{note}</p>
  </div>
);
