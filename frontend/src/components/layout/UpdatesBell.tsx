import { useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, Bell, CheckCircle2, ChevronRight, X } from 'lucide-react';
import { devicesApi } from '../../services/api';
import { badgeText, pendingUpdates, type PendingUpdate } from '../../utils/pendingUpdates';

/** The bell in the top bar: how many devices have an update, and which ones on a click. */
export default function UpdatesBell() {
  const [open, setOpen] = useState(false);
  const { data: devices } = useQuery({
    queryKey: ['devices'],
    queryFn: () => devicesApi.list().then((r) => r.data),
    refetchInterval: 60_000,
  });
  const updates = pendingUpdates(devices ?? []);
  const count = updates.length;
  const label = count === 0 ? 'Atualizações'
    : count === 1 ? '1 equipamento com atualização' : `${count} equipamentos com atualização`;

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="relative p-[7px] rounded-lg transition-colors hover:bg-surface-3"
        style={{ color: count > 0 ? 'var(--ink-2)' : 'var(--ink-3)' }}
        title={label}
        aria-label={label}
        aria-haspopup="dialog"
      >
        <Bell className="w-4 h-4" />
        {count > 0 && (
          <span
            aria-hidden
            className="absolute -top-[2px] -right-[2px] min-w-[15px] h-[15px] px-[3px] rounded-full flex items-center justify-center text-[9.5px] font-semibold leading-none num-tab"
            style={{ background: 'var(--warn)', color: 'var(--bg)', boxShadow: '0 0 0 2px var(--bg)' }}
          >
            {badgeText(count)}
          </span>
        )}
      </button>
      {open && <UpdatesDialog updates={updates} loaded={devices !== undefined} onClose={() => setOpen(false)} />}
    </>
  );
}

function UpdatesDialog({ updates, loaded, onClose }: { updates: PendingUpdate[]; loaded: boolean; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const count = updates.length;

  // The browser's own modal: it keeps the focus inside, closes on Esc and
  // gives the focus back to the bell. A layout effect, so that it closes while
  // still on the page; removed first, it would lose the focus.
  useLayoutEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);

  return createPortal(
    <dialog
      ref={ref}
      aria-labelledby="updates-title"
      onCancel={(e) => { e.preventDefault(); onClose(); }}
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
      className="m-auto p-0 w-[calc(100%-32px)] max-w-[460px] rounded-xl shadow-2xl backdrop:bg-black/40"
      style={{ background: 'var(--surface)', border: '1px solid var(--line)', color: 'var(--ink)' }}
    >
      <div className="flex flex-col max-h-[min(560px,80vh)]">
        <div className="flex items-start gap-3 pl-5 pr-3 pt-4 pb-3">
          <div className="flex-1 min-w-0">
            <h2 id="updates-title" className="text-[15px] font-semibold">Atualizações</h2>
            {count > 0 && (
              <p className="text-[12px] mt-0.5" style={{ color: 'var(--ink-3)' }}>
                {count === 1 ? '1 equipamento com versão nova' : `${count} equipamentos com versão nova`}
              </p>
            )}
          </div>
          <button type="button" onClick={onClose} title="Fechar" aria-label="Fechar"
            className="p-1.5 rounded-lg transition-colors hover:bg-surface-3" style={{ color: 'var(--ink-3)' }}>
            <X className="w-4 h-4" />
          </button>
        </div>

        {count === 0 ? (
          <div className="flex flex-col items-center gap-2 px-5 pt-4 pb-9 text-center text-[13px]" style={{ color: 'var(--ink-3)' }}>
            {loaded ? (
              <>
                <CheckCircle2 className="w-6 h-6" style={{ color: 'var(--good)' }} />
                Nenhuma atualização pendente
              </>
            ) : 'Carregando…'}
          </div>
        ) : (
          <>
            <ul className="flex-1 min-h-0 overflow-y-auto" style={{ borderTop: '1px solid var(--line-soft)' }}>
              {updates.map((u) => (
                <li key={u.id} className="border-b last:border-b-0" style={{ borderColor: 'var(--line-soft)' }}>
                  <Link to={`/devices/${u.id}?tab=firmware`} onClick={onClose}
                    className="group flex items-center gap-3 px-5 py-3 transition-colors hover:bg-surface-2">
                    <div className="flex-1 min-w-0">
                      <div className="text-[13px] font-medium truncate">{u.name}</div>
                      {u.items.map((item) => (
                        <div key={item.part} className="flex items-center gap-2 mt-1 text-[12px]" style={{ color: 'var(--ink-3)' }}>
                          <span className="w-[76px] flex-shrink-0">{item.part}</span>
                          {item.from && (
                            <>
                              <span className="mono">{item.from}</span>
                              <ArrowRight className="w-3 h-3 flex-shrink-0" />
                            </>
                          )}
                          <span className="mono font-medium" style={{ color: 'var(--ink)' }}>{item.to ?? 'versão nova'}</span>
                        </div>
                      ))}
                    </div>
                    <ChevronRight className="w-4 h-4 flex-shrink-0 transition-transform group-hover:translate-x-0.5" style={{ color: 'var(--ink-4)' }} />
                  </Link>
                </li>
              ))}
            </ul>
            <div className="px-5 py-3 text-right" style={{ borderTop: '1px solid var(--line-soft)' }}>
              <Link to="/firmware" onClick={onClose} className="text-[12.5px] font-medium hover:underline" style={{ color: 'var(--accent)' }}>
                Atualizar vários equipamentos
              </Link>
            </div>
          </>
        )}
      </div>
    </dialog>,
    document.body,
  );
}
