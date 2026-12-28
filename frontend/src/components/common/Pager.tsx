import { ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight } from 'lucide-react';
import { LOCALE } from '../../i18n/language';
import { PAGE_SIZES, type PageView } from '../../utils/pages';

/** First, previous, next and last page of a list, and how many rows each has. Nothing while the list fits on the smallest page. */
export default function Pager({ view, total, size, onPage, onSize, label }: {
  view: PageView; total: number; size: number; onPage: (n: number) => void; onSize: (n: number) => void;
  /** Which list this is, for who can't see it. */
  label: string;
}) {
  if (total <= PAGE_SIZES[0]!) return null;
  const arrow = (label: string, to: number, off: boolean, Icon: typeof ChevronLeft) => (
    <button type="button" onClick={() => onPage(to)} disabled={off} aria-label={label} title={label} className="btn-secondary p-1.5 disabled:opacity-40"><Icon className="w-4 h-4" /></button>
  );
  return (
    <nav className="p-3 px-4 border-t border-line flex flex-wrap items-center justify-between gap-3 text-xs text-ink-3" aria-label={label}>
      <span className="tabular-nums">{`${view.from} a ${view.to} de ${total.toLocaleString(LOCALE)}`}</span>
      <div className="flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-2 whitespace-nowrap">Por página
          <select className="input text-xs py-1 !w-auto" value={size} onChange={(e) => onSize(Number(e.target.value))}>
            {PAGE_SIZES.map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
        </label>
        <div className="flex items-center gap-1">
          {arrow('Primeira página', 1, view.page === 1, ChevronsLeft)}
          {arrow('Página anterior', view.page - 1, view.page === 1, ChevronLeft)}
          <span className="px-2 text-ink-2 tabular-nums whitespace-nowrap" aria-live="polite">{`pág. ${view.page} de ${view.pages}`}</span>
          {arrow('Próxima página', view.page + 1, view.page === view.pages, ChevronRight)}
          {arrow('Última página', view.pages, view.page === view.pages, ChevronsRight)}
        </div>
      </div>
    </nav>
  );
}
