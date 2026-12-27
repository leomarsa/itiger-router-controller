import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Copy, Heart, X } from 'lucide-react';
import { DEVELOPER, SUPPORT_PIX } from '../../brand';
import { contactQrSvg } from '../../utils/contactCard';
import { pixCode } from '../../utils/pix';

/** The heart in the top bar: opens the request to support the project by Pix. */
export default function SupportButton() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="p-[7px] rounded-lg transition-colors hover:bg-surface-3"
        style={{ color: 'var(--support)' }}
        title="Apoiar o projeto"
        aria-label="Apoiar o projeto"
        aria-haspopup="dialog"
      >
        <Heart className="w-4 h-4" />
      </button>
      {open && <SupportDialog onClose={() => setOpen(false)} />}
    </>
  );
}

function SupportDialog({ onClose }: { onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [copied, setCopied] = useState<{ what: 'key' | 'code'; ok: boolean } | null>(null);
  const code = pixCode();
  const qr = useMemo(() => contactQrSvg(code), [code]);

  // The browser's own modal, as in UpdatesBell: focus stays inside and goes back to the heart.
  useLayoutEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => { clearTimeout(timer.current); dialog?.close(); };
  }, []);

  const copy = async (what: 'key' | 'code', text: string) => {
    let ok = true;
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // The clipboard API needs HTTPS; the panel may be open over plain HTTP.
      // Inside the dialog, because the page behind a modal can't take the focus.
      const active = document.activeElement as HTMLElement | null;
      const area = document.createElement('textarea');
      area.value = text;
      area.style.cssText = 'position:fixed;top:0;left:0;opacity:0';
      ref.current?.appendChild(area);
      area.select();
      ok = document.execCommand('copy');
      area.remove();
      active?.focus();
    }
    setCopied({ what, ok });
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopied(null), 2000);
  };
  const result = copied && (copied.ok ? 'Copiado' : 'Não foi possível copiar');

  return createPortal(
    <dialog
      ref={ref}
      aria-labelledby="support-title"
      onCancel={(e) => { e.preventDefault(); onClose(); }}
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
      className="m-auto p-0 w-[calc(100%-32px)] max-w-[600px] max-h-[calc(100dvh-32px)] overflow-y-auto rounded-xl shadow-2xl backdrop:bg-black/40"
      style={{ background: 'var(--surface)', border: '1px solid var(--line)', color: 'var(--ink)' }}
    >
      <div className="relative">
        <div className="flex flex-col sm:flex-row">
          <div className="flex-1 min-w-0 p-6 flex flex-col gap-4">
            <Heart className="w-7 h-7" style={{ color: 'var(--support)' }} aria-hidden />
            <div>
              <h2 id="support-title" className="text-[20px] leading-tight font-semibold">Apoio ao projeto</h2>
              <p className="mt-2 text-[14px] leading-normal" style={{ color: 'var(--ink-2)' }}>
                O iTiger é gratuito e de código aberto, e vai continuar assim. Se ele ajuda no seu trabalho e você quiser apoiar o projeto, um Pix de qualquer valor é bem-vindo. A contribuição é opcional e não muda nada no seu acesso ao sistema.
              </p>
            </div>
            <div>
              <div className="text-[12px] mb-1.5" style={{ color: 'var(--ink-3)' }}>Chave Pix (e-mail)</div>
              <div className="flex items-center gap-1.5 rounded-lg pl-3 pr-1 py-1" style={{ background: 'var(--surface-2)', border: '1px solid var(--line)' }}>
                <span className="flex-1 min-w-0 break-all text-[14px] font-medium select-all">{SUPPORT_PIX.key}</span>
                <button type="button" onClick={() => copy('key', SUPPORT_PIX.key)} aria-label="Copiar chave Pix"
                  className="px-2.5 py-2 rounded-md text-[13px] font-medium transition-colors hover:bg-surface-3" style={{ color: 'var(--accent)' }}>
                  {copied?.what === 'key' ? result : 'Copiar'}
                </button>
              </div>
            </div>
            <button type="button" onClick={() => copy('code', code)}
              className="flex items-center justify-center gap-2 min-h-[44px] px-3.5 rounded-lg text-[14px] font-medium transition-opacity hover:opacity-90"
              style={{ background: 'var(--accent)', color: 'var(--accent-fg)' }}>
              {copied?.what === 'code' && copied.ok ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
              {copied?.what === 'code' ? result : 'Copiar código Pix'}
            </button>
            <span className="sr-only" role="status">{result}</span>
          </div>
          <div className="sm:w-[256px] flex-shrink-0 p-6 flex flex-col items-center justify-center gap-3 text-center border-t sm:border-t-0 sm:border-l"
            style={{ background: 'var(--surface-2)', borderColor: 'var(--line-soft)' }}>
            {/* White in the dark theme too: bank apps need dark on light. */}
            <div role="img" aria-label="QR code do Pix" className="w-[196px] h-[196px] overflow-hidden rounded-lg bg-white [&>svg]:block [&>svg]:w-full [&>svg]:h-full"
              dangerouslySetInnerHTML={{ __html: qr }} />
            <p className="text-[13px] leading-normal" style={{ color: 'var(--ink-2)' }}>Para contribuir, leia com o app do seu banco. Você escolhe o valor.</p>
          </div>
        </div>
        <p className="px-6 py-3 text-[12.5px] leading-normal" style={{ color: 'var(--ink-3)', borderTop: '1px solid var(--line-soft)' }}>
          Antes de confirmar, confira se quem recebe é {DEVELOPER.name}.
        </p>
        <button type="button" onClick={onClose} title="Fechar" aria-label="Fechar"
          className="absolute top-2.5 right-2.5 p-1.5 rounded-lg transition-colors hover:bg-surface-3" style={{ color: 'var(--ink-3)' }}>
          <X className="w-4 h-4" />
        </button>
      </div>
    </dialog>,
    document.body,
  );
}
