import { useState, type FormEvent } from 'react';
import { Pencil } from 'lucide-react';
import type { PtpLink } from '../../services/api';
import { EndLink } from './LinkEnd';

/** The link's nickname, or its two radios. Whoever can change the link edits the nickname here; left empty, it goes. */
export default function LinkTitle({ link, onRename }: { link: PtpLink; onRename: ((nickname: string | null) => Promise<unknown>) | null }) {
  const [text, setText] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const save = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await onRename!(text!.trim() || null);
      setText(null);
    } catch {
      // The window shows why, and what was typed stays.
    } finally {
      setSaving(false);
    }
  };
  if (text !== null) {
    return (
      <form onSubmit={(e) => void save(e)} className="flex flex-wrap items-center gap-2 min-w-0">
        <input autoFocus className="input text-sm py-1.5 w-64 max-w-full" value={text} maxLength={80} onChange={(e) => setText(e.target.value)} disabled={saving}
          onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); setText(null); } }} placeholder="Vazio usa os nomes dos rádios" aria-label="Apelido do enlace" />
        <button type="submit" disabled={saving} className="btn-primary text-xs py-1.5 px-3 disabled:opacity-50">Salvar</button>
        <button type="button" onClick={() => setText(null)} disabled={saving} className="btn-secondary text-xs py-1.5 px-3">Cancelar</button>
      </form>
    );
  }
  return (
    <div className="flex items-center gap-1.5 min-w-0">
      <h2 className="text-lg sm:text-xl font-semibold text-ink break-words min-w-0">
        {link.nickname ?? <><EndLink end={link.ap} /> <span className="font-normal text-ink-3">↔</span> <EndLink end={link.station} /></>}
      </h2>
      {onRename && (
        <button onClick={() => setText(link.nickname ?? '')} className="p-1.5 rounded-lg text-ink-3 hover:bg-surface-3 flex-shrink-0" aria-label={link.nickname ? 'Mudar o apelido' : 'Dar um apelido'} title={link.nickname ? 'Mudar o apelido' : 'Dar um apelido'}>
          <Pencil className="w-4 h-4" />
        </button>
      )}
    </div>
  );
}
