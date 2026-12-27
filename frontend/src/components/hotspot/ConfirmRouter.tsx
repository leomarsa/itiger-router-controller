import { useId, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle } from 'lucide-react';
import { sitesApi } from '../../services/api';
import type { Device } from '../../types';
import { sameName } from '../../utils/hotspotOnline';
import { Dialog } from '../guestPortal/parts';

/** The last stop before a router is configured: which one it is, what changes, and its name typed by hand. */
export default function ConfirmRouter({ device, children, onConfirm, onClose }: {
  device: Device;
  /** What will change. */
  children: ReactNode;
  onConfirm: (typed: string) => void;
  onClose: () => void;
}) {
  const id = useId();
  const [typed, setTyped] = useState('');
  const { data: sites } = useQuery({ queryKey: ['sites'], queryFn: () => sitesApi.list().then((r) => r.data), staleTime: 300_000 });
  const facts: [string, string][] = [
    ['Nome', device.name], ['Endereço IP', device.ip_address], ['Modelo', device.model || '—'],
    ['Site', sites?.find((s) => s.id === device.site_id)?.name ?? '—'],
  ];
  return (
    <Dialog title="Configurar esta RB?" onClose={onClose}>
      <dl className="grid grid-cols-2 gap-x-6 gap-y-3 text-sm rounded-lg border border-gray-200 dark:border-slate-700 p-4">
        {facts.map(([k, v]) => (
          <div key={k} className="min-w-0"><dt className="text-xs text-gray-500 dark:text-slate-400">{k}</dt><dd className="font-medium text-gray-900 dark:text-white break-words">{v}</dd></div>
        ))}
      </dl>
      <div className="text-sm text-gray-700 dark:text-slate-300">{children}</div>
      <p className="flex items-start gap-2 text-sm text-amber-700 dark:text-amber-400"><AlertTriangle className="w-4 h-4 flex-shrink-0 mt-0.5" />Se esta RB já atende clientes ou outra rede, pare e confira antes.</p>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (sameName(typed, device.name)) onConfirm(typed); }}>
        <div>
          <label className="label" htmlFor={`${id}-name`}>Digite o nome da RB para liberar o botão</label>
          <input id={`${id}-name`} className="input w-full" autoFocus autoComplete="off" spellCheck={false} value={typed} onChange={(e) => setTyped(e.target.value)} />
        </div>
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" className="btn-secondary" onClick={onClose}>Cancelar</button>
          <button className="btn-primary" disabled={!sameName(typed, device.name)}>Configurar esta RB</button>
        </div>
      </form>
    </Dialog>
  );
}
