import { useEffect, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, X } from 'lucide-react';

export const errorText = (e: unknown, fallback: string): string =>
  (e as { response?: { data?: { error?: string } } })?.response?.data?.error ?? fallback;

export function Failure({ children }: { children: ReactNode }) {
  return (
    <p role="alert" className="text-sm text-red-600 dark:text-red-400 flex items-start gap-1.5">
      <AlertTriangle className="w-4 h-4 flex-shrink-0 mt-0.5" /><span>{children}</span>
    </p>
  );
}

export function Section({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  return (
    <section className="card p-5 space-y-4">
      <div>
        <h3 className="text-sm font-semibold text-gray-900 dark:text-white">{title}</h3>
        {note && <p className="text-xs text-gray-500 dark:text-slate-400 mt-0.5">{note}</p>}
      </div>
      {children}
    </section>
  );
}

export function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return createPortal(
    <div className="fixed inset-0 z-[60] flex items-center justify-center sm:p-6" role="dialog" aria-modal="true" aria-label={title}>
      <button className="absolute inset-0 bg-black/40 cursor-default" aria-label="Fechar" onClick={onClose} />
      <div className="card relative w-full max-w-3xl max-sm:h-full max-h-full overflow-y-auto p-5 space-y-5 shadow-xl">
        <div className="flex items-start gap-3">
          <h2 className="text-lg font-bold text-gray-900 dark:text-white flex-1 min-w-0 break-words">{title}</h2>
          <button className="p-1.5 rounded-lg text-gray-400 hover:bg-gray-100 dark:hover:bg-slate-700" aria-label="Fechar" onClick={onClose}><X className="w-5 h-5" /></button>
        </div>
        {children}
      </div>
    </div>, document.body);
}
