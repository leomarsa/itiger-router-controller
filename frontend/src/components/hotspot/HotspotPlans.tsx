import { useId, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { ArrowDown, ArrowUp, Pencil, Plus, Trash2 } from 'lucide-react';
import { paymentsApi, plansApi, type HotspotPlan, type PlanForm } from '../../services/api';
import type { Device } from '../../types';
import { spanOf } from '../../utils/finance';
import { money, moved, splitMinutes, toCents, UNITS, type Unit } from '../../utils/plans';
import { Dialog, errorText, Failure } from '../guestPortal/parts';

const UNIT_LABELS: Record<Unit, string> = { minutes: 'minutos', hours: 'horas', days: 'dias' };
const KEY = ['hotspot-plans'];

function duration(minutes: number): string {
  const { amount, unit } = splitMinutes(minutes);
  if (unit === 'days') return amount === 1 ? '1 dia' : `${amount} dias`;
  if (unit === 'hours') return amount === 1 ? '1 hora' : `${amount} horas`;
  return `${amount} minutos`;
}

/** How the minutes count, for who sells. */
const counting = (p: HotspotPlan): string => {
  if (!p.use_within_minutes) return 'Conta desde a ativação';
  const limit = p.use_within_minutes === UNITS.days ? '24 horas' : duration(p.use_within_minutes);
  return `Conta por uso, em até ${limit} depois da ativação`;
};

function Form({ plan, routers, onClose, onSaved }: { plan: HotspotPlan | null; routers: Device[]; onClose: () => void; onSaved: () => void }) {
  const id = useId();
  const time = splitMinutes(plan?.minutes ?? UNITS.days);
  const [name, setName] = useState(plan?.name ?? '');
  const [price, setPrice] = useState(plan ? (plan.price_cents / 100).toFixed(2).replace('.', ',') : '');
  const [amount, setAmount] = useState(String(time.amount));
  const [unit, setUnit] = useState<Unit>(time.unit);
  // Until somebody chooses: hours count by use, days from the first login.
  const [picked, setPicked] = useState<'use' | 'clock' | null>(plan ? (plan.use_within_minutes ? 'use' : 'clock') : null);
  const mode = picked ?? (unit === 'days' ? 'clock' : 'use');
  const limit = splitMinutes(plan?.use_within_minutes ?? UNITS.days);
  const [within, setWithin] = useState(String(limit.unit === 'days' && limit.amount === 1 ? 24 : limit.amount));
  const [withinUnit, setWithinUnit] = useState<Unit>(limit.unit === 'days' && limit.amount === 1 ? 'hours' : limit.unit);
  const [down, setDown] = useState(plan?.down_mbps ? String(plan.down_mbps) : '');
  const [up, setUp] = useState(plan?.up_mbps ? String(plan.up_mbps) : '');
  const [devices, setDevices] = useState(String(plan?.max_devices ?? 1));
  const [all, setAll] = useState(plan?.all_routers ?? true);
  // One that lost its Hotspot mark is not offered any more, so it leaves the plan too.
  const [chosen, setChosen] = useState<number[]>((plan?.device_ids ?? []).filter((d) => routers.some((r) => r.id === d)));
  const [active, setActive] = useState(plan?.active ?? true);
  const cents = toCents(price);
  const speed = (text: string) => (text.trim() ? Number(text) : null);

  const save = useMutation({
    meta: { inlineError: true },
    mutationFn: (form: PlanForm) => (plan ? plansApi.update(plan.id, form) : plansApi.create(form)),
    onSuccess: () => { onSaved(); onClose(); },
  });
  const number = 'input w-full';
  return (
    <Dialog title={plan ? 'Editar plano' : 'Novo plano'} onClose={onClose}>
      <form className="space-y-4" onSubmit={(e) => {
        e.preventDefault();
        if (cents !== null) save.mutate({
          name, price_cents: cents, minutes: Math.round(Number(amount) * UNITS[unit]),
          use_within_minutes: mode === 'use' ? Math.round(Number(within) * UNITS[withinUnit]) : null, down_mbps: speed(down), up_mbps: speed(up),
          max_devices: Number(devices), active, all_routers: all, device_ids: all ? [] : chosen,
        });
      }}>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="label" htmlFor={`${id}-name`}>Nome do plano</label>
            <input id={`${id}-name`} className={number} required minLength={2} maxLength={40} value={name} onChange={(e) => setName(e.target.value)} placeholder="Ex.: Um dia" />
          </div>
          <div>
            <label className="label" htmlFor={`${id}-price`}>Valor (R$)</label>
            <input id={`${id}-price`} className={number} required inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} placeholder="5,00" aria-invalid={price !== '' && cents === null} />
            {price !== '' && cents === null && <p className="mt-1 text-xs text-red-600 dark:text-red-400">Escreva o valor assim: 5,00</p>}
          </div>
          <div>
            <label className="label" htmlFor={`${id}-time`}>Duração</label>
            <div className="flex gap-2">
              <input id={`${id}-time`} type="number" min={1} step={1} required className="input w-24" value={amount} onChange={(e) => setAmount(e.target.value)} />
              <select className="input flex-1 min-w-0" aria-label="Unidade da duração" value={unit} onChange={(e) => setUnit(e.target.value as Unit)}>
                {(Object.keys(UNITS) as Unit[]).map((u) => <option key={u} value={u}>{UNIT_LABELS[u]}</option>)}
              </select>
            </div>
          </div>
          <div>
            <label className="label" htmlFor={`${id}-devices`}>Aparelhos ao mesmo tempo</label>
            <input id={`${id}-devices`} type="number" min={1} max={10} step={1} required className={number} value={devices} onChange={(e) => setDevices(e.target.value)} />
            <p className="mt-1 text-xs text-ink-3">Quantos podem usar a mesma compra.</p>
          </div>
          <div>
            <label className="label" htmlFor={`${id}-down`}>Download (Mbps)</label>
            <input id={`${id}-down`} type="number" min={1} max={1000} step={1} required={up !== ''} className={number} value={down} onChange={(e) => setDown(e.target.value)} />
          </div>
          <div>
            <label className="label" htmlFor={`${id}-up`}>Upload (Mbps)</label>
            <input id={`${id}-up`} type="number" min={1} max={1000} step={1} required={down !== ''} className={number} value={up} onChange={(e) => setUp(e.target.value)} />
          </div>
          <p className="sm:col-span-2 -mt-3 text-xs text-ink-3">Em branco, vale o limite que já existe no roteador.</p>
        </div>
        <fieldset className="space-y-2 text-sm text-ink-2">
          <legend className="label">Como o tempo conta</legend>
          <label className="flex items-start gap-2"><input type="radio" className="mt-1" name={`${id}-mode`} checked={mode === 'use'} onChange={() => setPicked('use')} />
            <span>Por uso<span className="block text-xs text-ink-3">Só enquanto está conectado. Ao sair, para, e o visitante usa o resto depois.</span></span></label>
          {mode === 'use' && (
            <div className="pl-6">
              <label className="label" htmlFor={`${id}-within`}>Prazo para usar, a partir da primeira conexão</label>
              <div className="flex gap-2 max-w-xs">
                <input id={`${id}-within`} type="number" min={1} step={1} required className="input w-24" value={within} onChange={(e) => setWithin(e.target.value)} />
                <select className="input flex-1 min-w-0" aria-label="Unidade do prazo" value={withinUnit} onChange={(e) => setWithinUnit(e.target.value as Unit)}>
                  {(Object.keys(UNITS) as Unit[]).map((u) => <option key={u} value={u}>{UNIT_LABELS[u]}</option>)}
                </select>
              </div>
              <p className="mt-1 text-xs text-ink-3">É até quando ele pode gastar o tempo do plano, não a duração. Exemplo: plano de 2 horas com prazo de 24 horas. O visitante usa 1 hora agora, sai, e usa a outra hora até o dia seguinte.</p>
              {Number(within) * UNITS[withinUnit] === Number(amount) * UNITS[unit] && (
                <p className="mt-1 text-xs text-amber-700 dark:text-amber-400">O prazo é igual à duração, então o visitante não consegue pausar: é o mesmo que contar desde a ativação. Aumente o prazo para ele usar o resto depois.</p>
              )}
            </div>
          )}
          <label className="flex items-start gap-2"><input type="radio" className="mt-1" name={`${id}-mode`} checked={mode === 'clock'} onChange={() => setPicked('clock')} />
            <span>Desde a ativação<span className="block text-xs text-ink-3">Sem parar desde a primeira conexão, mesmo desconectado.</span></span></label>
        </fieldset>
        <fieldset className="space-y-2 text-sm text-ink-2">
          <legend className="label">Onde vender</legend>
          <label className="flex items-center gap-2"><input type="radio" name={`${id}-where`} checked={all} onChange={() => setAll(true)} />Todos os roteadores com hotspot</label>
          <label className="flex items-center gap-2"><input type="radio" name={`${id}-where`} checked={!all} onChange={() => setAll(false)} />Só nestes</label>
          {!all && (routers.length === 0
            ? <p className="pl-6 text-ink-3">Nenhum equipamento liberado para o Wi-Fi de visitantes ainda.</p>
            : <div className="pl-6 grid sm:grid-cols-2 gap-2 max-h-48 overflow-y-auto">
                {routers.map((r) => (
                  <label key={r.id} className="flex items-center gap-2 min-w-0">
                    <input type="checkbox" checked={chosen.includes(r.id)} onChange={(e) => setChosen(e.target.checked ? [...chosen, r.id] : chosen.filter((c) => c !== r.id))} />
                    <span className="truncate">{r.name}</span>
                  </label>
                ))}
              </div>)}
        </fieldset>
        <label className="flex items-center gap-2 text-sm text-ink-2"><input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} />Plano ligado</label>
        {plan && <p className="text-xs text-ink-3">A mudança vale só para compras novas. Quem já comprou fica como estava.</p>}
        {save.error && <Failure>{errorText(save.error, 'Não foi possível salvar o plano.')}</Failure>}
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" className="btn-secondary" onClick={onClose}>Cancelar</button>
          <button className="btn-primary" disabled={cents === null || (!all && chosen.length === 0) || save.isPending}>{save.isPending ? 'Salvando…' : 'Salvar plano'}</button>
        </div>
      </form>
    </Dialog>
  );
}

const lastMonth = () => {
  const { from, to } = spanOf('30', { from: '', to: '' })!;
  return { from: from!.toISOString(), to: to.toISOString(), previous_from: null, previous_to: null, device_id: null, test: false, bucket: 'month', time_zone: Intl.DateTimeFormat().resolvedOptions().timeZone } as const;
};

/** How a plan has been selling, against the one that sells the most. */
const Sold = ({ sales, cents, top }: { sales: number; cents: number; top: number }) => (
  <div className="w-full sm:w-44 text-xs text-ink-3">
    <div className="flex justify-between gap-2"><span>{sales === 1 ? '1 venda' : `${sales} vendas`}</span><span className="font-medium text-ink-2 tabular-nums">{money(cents)}</span></div>
    <div className="my-1 h-1.5 rounded-full bg-surface-3 overflow-hidden" aria-hidden><div className="h-full rounded-full" style={{ width: `${(cents / top) * 100}%`, background: 'var(--accent)' }} /></div>
    <span>Últimos 30 dias</span>
  </div>
);

/** Guest Wi-Fi, Plans: what guests will be able to buy, in the order they will see it. */
export default function HotspotPlans({ routers }: { routers: Device[] }) {
  const qc = useQueryClient();
  const [editing, setEditing] = useState<HotspotPlan | 'new' | null>(null);
  const { data: plans, error } = useQuery({ queryKey: KEY, queryFn: () => plansApi.list().then((r) => r.data) });
  const byUse = plans?.some((p) => p.active && p.use_within_minutes) ?? false;
  const old = useQuery({ queryKey: ['hotspot-plans-old-pages'], queryFn: () => plansApi.oldPages().then((r) => r.data), enabled: byUse });
  const recent = useQuery({ queryKey: ['hotspot-plans-sold'], queryFn: () => paymentsApi.finance(lastMonth()).then((r) => r.data.plans), staleTime: 60_000 });
  const sold = recent.data && new Map(recent.data.map((g) => [g.name, g]));
  const top = Math.max(1, ...(recent.data ?? []).map((g) => g.gross_cents));
  const refresh = () => { void qc.invalidateQueries({ queryKey: KEY }); };
  const order = useMutation({ meta: { inlineError: true }, mutationFn: (ids: number[]) => plansApi.order(ids), onSuccess: (r) => qc.setQueryData(KEY, r.data) });
  const starter = useMutation({ meta: { inlineError: true }, mutationFn: () => plansApi.starter(), onSuccess: (r) => qc.setQueryData(KEY, r.data) });
  const remove = useMutation({ meta: { inlineError: true }, mutationFn: (id: number) => plansApi.remove(id), onSuccess: refresh });
  if (error && !plans) return <div className="card p-5"><Failure>{errorText(error, 'Não foi possível carregar os planos.')}</Failure></div>;
  if (!plans) return null;
  const icon = 'p-2 rounded-lg text-gray-400 enabled:hover:bg-gray-100 dark:enabled:hover:bg-slate-700 disabled:opacity-30';
  // Said only of a plan that isn't sold everywhere.
  const where = (p: HotspotPlan) => (p.device_ids.map((d) => routers.find((r) => r.id === d)?.name).filter(Boolean).join(', ') || 'Nenhum roteador');

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-ink-2 max-w-2xl">Os planos aparecem ao visitante nesta ordem, nos roteadores com a venda por Pix ligada na página do visitante.</p>
        <button className="btn-primary flex items-center gap-1.5 self-start whitespace-nowrap" onClick={() => setEditing('new')}><Plus className="w-4 h-4" />Novo plano</button>
      </div>
      {(order.error || remove.error || starter.error) && <Failure>{errorText(order.error ?? remove.error ?? starter.error, 'Não foi possível salvar a mudança.')}</Failure>}
      {byUse && old.data && old.data.length > 0 && (
        <div className="card p-4 text-sm text-ink-2 space-y-2">
          <p>Os planos por uso ainda não aparecem ao visitante nestes roteadores, porque os termos em vigor não explicam essa contagem. Abra a página do visitante, confira os textos novos, marque que foram revisados e salve.</p>
          <p className="flex flex-wrap gap-x-4 gap-y-1">{old.data.map((r) => <Link key={r.id} className="text-blue-600 dark:text-blue-400 hover:underline" to={`/wireless/guest?tab=routers&router=${r.id}`}>{r.name}</Link>)}</p>
        </div>
      )}
      {plans.length === 0 ? (
        <div className="card p-8 text-center text-sm text-ink-2 space-y-3">
          <p>Nenhum plano ainda. Crie o seu, ou comece com esta tabela e mude o que quiser:</p>
          <ul className="space-y-1">
            <li>1 hora por R$ 3,00, contada por uso, em até 24 horas</li>
            <li>1 dia por R$ 8,00</li>
            <li>7 dias por R$ 29,90, para 2 aparelhos</li>
            <li>Evento de 2 dias por R$ 15,00, que começa desligado</li>
          </ul>
          <button className="btn-secondary" disabled={starter.isPending} onClick={() => starter.mutate()}>{starter.isPending ? 'Criando…' : 'Criar estes 4 planos'}</button>
        </div>
      ) : (
        <ul className="card divide-y divide-line-soft">
          {plans.map((p, i) => (
            <li key={p.id} className="p-4 flex flex-wrap items-center gap-x-4 gap-y-2">
              <div className={clsx('min-w-0 flex-1 basis-full sm:basis-0', !p.active && 'opacity-60')}>
                <p className="font-medium text-ink break-words">
                  {p.name}
                  {!p.active && <span className="ml-2 text-xs px-1.5 py-0.5 rounded font-medium bg-gray-100 dark:bg-slate-700 text-ink-2">Desligado</span>}
                </p>
                <p className="text-sm text-ink-2">
                  {[duration(p.minutes), p.down_mbps ? `${p.down_mbps}/${p.up_mbps} Mbps` : 'Velocidade do roteador', p.max_devices === 1 ? '1 aparelho' : `${p.max_devices} aparelhos`].join(' · ')}
                </p>
                <p className="text-sm text-ink-2">{counting(p)}</p>
                {!p.all_routers && <p className="text-xs text-ink-3 break-words">{where(p)}</p>}
              </div>
              {sold && <Sold sales={sold.get(p.name)?.sales ?? 0} cents={sold.get(p.name)?.gross_cents ?? 0} top={top} />}
              <strong className={clsx('text-lg font-bold tabular-nums text-ink', !p.active && 'opacity-60')}>{money(p.price_cents)}</strong>
              <div className="flex items-center ml-auto sm:ml-0">
                <button className={icon} title="Subir" aria-label={`Subir ${p.name}`} disabled={i === 0 || order.isPending} onClick={() => order.mutate(moved(plans.map((x) => x.id), i, -1))}><ArrowUp className="w-4 h-4" /></button>
                <button className={icon} title="Descer" aria-label={`Descer ${p.name}`} disabled={i === plans.length - 1 || order.isPending} onClick={() => order.mutate(moved(plans.map((x) => x.id), i, 1))}><ArrowDown className="w-4 h-4" /></button>
                <button className={icon} title="Editar" aria-label={`Editar ${p.name}`} onClick={() => setEditing(p)}><Pencil className="w-4 h-4" /></button>
                <button className={clsx(icon, 'enabled:hover:text-red-600')} title="Remover" aria-label={`Remover ${p.name}`} disabled={remove.isPending}
                  onClick={() => { if (confirm('Remover este plano? Quem já comprou não perde o acesso.')) remove.mutate(p.id); }}><Trash2 className="w-4 h-4" /></button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {editing && <Form plan={editing === 'new' ? null : editing} routers={routers} onClose={() => setEditing(null)} onSaved={refresh} />}
    </div>
  );
}
