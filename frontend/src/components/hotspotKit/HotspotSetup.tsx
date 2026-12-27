import { useState, type ReactNode } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { AlertTriangle, CheckCircle, RefreshCw, Router, Undo2 } from 'lucide-react';
import clsx from 'clsx';
import { guestWifiApi, type KitId, type KitOptions, type KitPlan, type KitResult } from '../../services/api';
import { problemText, stepText } from '../../utils/routerKit';
import type { Device } from '../../types';
import ConfirmRouter from '../hotspot/ConfirmRouter';

const errorText = (e: unknown): string =>
  (e as { response?: { data?: { error?: string } } })?.response?.data?.error || 'Não foi possível falar com a RB. Tente de novo.';

const KITS: { id: KitId; name: string; bits: number }[] = [
  { id: 'hex', name: 'RB760iGS (hEX S), rede pequena', bits: 24 },
  { id: 'rb4011', name: 'RB4011, rede maior', bits: 22 },
  { id: 'other', name: 'Outro modelo', bits: 24 },
];

function Note({ tone, children }: { tone: 'warn' | 'error'; children: ReactNode }) {
  return (
    <div role={tone === 'error' ? 'alert' : undefined} className={clsx('flex items-start gap-2 p-3 rounded-lg text-sm', tone === 'error'
      ? 'bg-red-50 dark:bg-red-900/20 text-red-700 dark:text-red-400' : 'bg-amber-50 dark:bg-amber-900/20 text-amber-700 dark:text-amber-400')}>
      <AlertTriangle className="w-4 h-4 flex-shrink-0 mt-0.5" /><div>{children}</div>
    </div>
  );
}

/** What was done, and the one thing left: the guests' page. */
function Done({ result, onDone, onPage }: { result: KitResult; onDone: () => void; onPage: () => void }) {
  if (result.guard?.auto_reverting || !result.steps) {
    return (
      <div className="card p-6 max-w-2xl space-y-4">
        <h2 className="flex items-center gap-2 text-base font-semibold text-gray-900 dark:text-white"><Undo2 className="w-5 h-5 text-amber-500" />A RB está voltando ao que era</h2>
        <p className="text-sm text-gray-600 dark:text-slate-300">O servidor perdeu o contato com ela durante a configuração. Ela desfaz tudo sozinha e volta em alguns minutos. Depois disso, tente de novo.</p>
        <button className="btn-primary" onClick={onDone}>Entendi</button>
      </div>
    );
  }
  return (
    <div className="card p-6 max-w-2xl space-y-4">
      <h2 className="flex items-center gap-2 text-base font-semibold text-gray-900 dark:text-white"><CheckCircle className="w-5 h-5 text-green-500" />RB configurada</h2>
      <p className="text-sm text-gray-600 dark:text-slate-300">
        Ligue o ponto de acesso na porta dos visitantes, com o DHCP dele desligado. Quem conectar no Wi-Fi já recebe endereço desta RB.
      </p>
      {result.page === 'installed' && <p className="text-sm text-gray-600 dark:text-slate-300">A página do visitante também já está na RB.</p>}
      {result.page === 'off' && <Note tone="warn">Falta a página do visitante. Até ela ser ativada, a RB mostra a página de login padrão do MikroTik.</Note>}
      {result.page === 'failed' && <Note tone="warn">O hotspot está pronto, mas a página do visitante não foi colocada na RB. Tente pelo botão “Usar no roteador” na aba da página.</Note>}
      <div className="flex flex-wrap gap-3">
        {result.page !== 'installed' && <button className="btn-primary" onClick={onPage}>Abrir a página do visitante</button>}
        <button className={result.page === 'installed' ? 'btn-primary' : 'btn-secondary'} onClick={onDone}>Ir para acessos e vouchers</button>
      </div>
    </div>
  );
}

function KitForm({ device, first, onDone, onPage }: { device: Device; first: KitPlan; onDone: () => void; onPage: () => void }) {
  const [form, setForm] = useState<KitOptions>(first.options);
  const [plan, setPlan] = useState(first);
  const [asking, setAsking] = useState(false);
  const check = useMutation({
    meta: { inlineError: true },
    mutationFn: (o: KitOptions) => guestWifiApi.planKit(device.id, o).then((r) => r.data),
    onSuccess: setPlan,
  });
  const apply = useMutation({ meta: { inlineError: true }, mutationFn: (typed: string) => guestWifiApi.applyKit(device.id, plan.options, typed).then((r) => r.data) });
  if (apply.data) return <Done result={apply.data} onDone={onDone} onPage={onPage} />;

  const set = (change: Partial<KitOptions>) => { apply.reset(); setForm((f) => ({ ...f, ...change })); };
  const chooseKit = (id: KitId) => {
    const bits = KITS.find((k) => k.id === id)!.bits;
    set({ kit: id, gateway: form.gateway.replace(/\/\d+$/, `/${bits}`) });
  };
  const changed = JSON.stringify(form) !== JSON.stringify(plan.options);
  const busy = check.isPending || apply.isPending;
  const failure = apply.error ?? check.error;
  // Nothing on this form can solve these.
  const stuck = first.problems.some((p) => ['version', 'hotspot', 'device_mode', 'unreachable', 'dhcp', 'no_ports'].includes(p.code));

  return (
    <div className="card p-6 max-w-2xl space-y-5">
      <div>
        <h2 className="flex items-center gap-2 text-base font-semibold text-gray-900 dark:text-white"><Router className="w-5 h-5 text-blue-500" />Configurar a RB inteira</h2>
        <p className="mt-1 text-sm text-gray-500 dark:text-slate-400">
          Basta a RB estar cadastrada e online. O iTiger faz o resto: bridge, rede dos visitantes, hotspot, NAT e isolamento. A entrada de internet não muda, então a RB pode ir para qualquer local. Se o contato com ela se perder no meio, ela volta sozinha ao que era.
        </p>
        <p className="mt-2 text-xs text-gray-500 dark:text-slate-400 font-mono">{first.model} · {'RouterOS '}{first.version}</p>
      </div>

      {stuck ? first.problems.map((p) => <Note key={p.code} tone="error">{problemText(p)}</Note>) : (
        <>
          <fieldset disabled={busy} className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="label" htmlFor="kit-model">Modelo</label>
              <select id="kit-model" className="input" value={form.kit} onChange={(e) => chooseKit(e.target.value as KitId)}>
                {KITS.map((k) => <option key={k.id} value={k.id}>{k.name}</option>)}
              </select>
            </div>
            <div>
              <label className="label" htmlFor="kit-gateway">Rede dos visitantes</label>
              <input id="kit-gateway" className="input font-mono" value={form.gateway} onChange={(e) => set({ gateway: e.target.value })} />
              <p className="text-xs text-gray-500 dark:text-slate-400 mt-1">Final /24 para até 245 aparelhos, /22 para até 1.013.</p>
            </div>
            <fieldset className="sm:col-span-2">
              <legend className="label">Portas dos pontos de acesso</legend>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {first.ports.map((p) => (
                  <label key={p.name} className="flex items-start gap-2 text-sm text-gray-700 dark:text-slate-300">
                    <input type="checkbox" className="mt-0.5 w-4 h-4 rounded" checked={form.ports.includes(p.name)}
                      onChange={(e) => set({ ports: first.ports.map((x) => x.name).filter((n) => (n === p.name ? e.target.checked : form.ports.includes(n))) })} />
                    <span>{p.name}
                      <span className="block text-xs text-gray-500 dark:text-slate-400">{[p.running ? 'com cabo' : 'sem cabo', ...(p.bridge ? [`na bridge ${p.bridge}`] : [])].join(', ')}</span>
                    </span>
                  </label>
                ))}
              </div>
              <p className="text-xs text-gray-500 dark:text-slate-400 mt-2">{`A porta ${first.internet ?? ''} não aparece porque é por ela que chegam a internet e este servidor.`}</p>
            </fieldset>
            <div>
              <label className="label" htmlFor="kit-rate">Velocidade por visitante (envio/recebimento)</label>
              <input id="kit-rate" className="input font-mono" value={form.rate} onChange={(e) => set({ rate: e.target.value })} placeholder="10M/10M" />
            </div>
          </fieldset>

          {!changed && plan.problems.map((p) => <Note key={p.code + (p.port ?? '')} tone="error">{problemText(p)}</Note>)}
          {!changed && plan.steps.length > 0 && (
            <div>
              <h3 className="text-sm font-semibold text-gray-900 dark:text-white mb-2">O que será feito nesta RB</h3>
              <ol className="list-decimal pl-5 space-y-1.5 text-sm text-gray-600 dark:text-slate-300">
                {plan.steps.map((s) => <li key={s.code}>{stepText(s)}</li>)}
              </ol>
            </div>
          )}
          {failure && <Note tone="error">{errorText(failure)}</Note>}

          <div className="flex flex-wrap items-center justify-end gap-3">
            {apply.isPending && <p className="text-sm text-gray-500 dark:text-slate-400" role="status">Configurando. Pode levar dois minutos; não desligue a RB.</p>}
            {changed || plan.steps.length === 0 || check.error ? (
              <button className="btn-primary inline-flex items-center gap-2" disabled={busy} onClick={() => { apply.reset(); check.mutate(form); }}>
                {check.isPending && <RefreshCw className="w-4 h-4 animate-spin" />}Conferir
              </button>
            ) : (
              <button className="btn-primary inline-flex items-center gap-2" disabled={busy} onClick={() => setAsking(true)}>
                {apply.isPending && <RefreshCw className="w-4 h-4 animate-spin" />}Configurar agora
              </button>
            )}
          </div>
        </>
      )}
      {asking && (
        <ConfirmRouter device={device} onClose={() => setAsking(false)} onConfirm={(typed) => { setAsking(false); apply.mutate(typed); }}>
          <h3 className="font-semibold text-gray-900 dark:text-white mb-2">O que será feito nesta RB</h3>
          <ol className="list-decimal pl-5 space-y-1.5">{plan.steps.map((s) => <li key={s.code}>{stepText(s)}</li>)}</ol>
        </ConfirmRouter>
      )}
    </div>
  );
}

/** A router with no hotspot: configure all of it, or only the hotspot by hand (children). */
export default function HotspotSetup({ device, wired, onDone, onPage, children }: {
  device: Device; wired: boolean; onDone: () => void; onPage: () => void; children: ReactNode;
}) {
  const [manual, setManual] = useState(!wired);
  // Read once: configuring changes the answer, and the result has to stay on screen.
  const first = useQuery({
    queryKey: ['router-kit', device.id], queryFn: () => guestWifiApi.planKit(device.id, {}).then((r) => r.data),
    enabled: !manual, staleTime: Infinity, gcTime: 0, retry: false, refetchOnWindowFocus: false,
  });
  return (
    <div className="space-y-4">
      <button type="button" className="text-sm text-blue-600 dark:text-blue-400 hover:underline" onClick={() => setManual((m) => !m)}>
        {manual ? 'Configurar a RB inteira automaticamente' : 'Prefiro criar só o hotspot, escolhendo cada opção'}
      </button>
      {manual ? children : first.data ? (
        <KitForm device={device} first={first.data} onDone={onDone} onPage={onPage} />
      ) : first.error ? (
        <div className="card p-6 max-w-2xl space-y-4">
          <Note tone="error">{errorText(first.error)}</Note>
          <button className="btn-secondary" onClick={() => void first.refetch()}>Tentar de novo</button>
        </div>
      ) : (
        <div className="card p-10 max-w-2xl text-center text-sm text-gray-500 dark:text-slate-400"><RefreshCw className="w-4 h-4 animate-spin inline mr-2" />Lendo a RB...</div>
      )}
    </div>
  );
}
