import { useId, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { CreditCard, Pencil, Plus, RefreshCw, Trash2 } from 'lucide-react';
import { gatewaysApi, type GatewayProvider, type PaymentGateway } from '../../services/api';
import { useDateTimeFormat } from '../../hooks/useDateTimeFormat';
import { Dialog } from '../guestPortal/parts';
import { Failure, Section } from './WhatsAppSettings';

const PROVIDERS: Record<GatewayProvider, { name: string; key: string; where: string }> = {
  mercadopago: { name: 'Mercado Pago', key: 'Access Token', where: 'https://www.mercadopago.com.br/developers/panel/app' },
  pagbank: { name: 'PagBank (PagSeguro)', key: 'Token', where: 'https://developer.pagbank.com.br' },
  asaas: { name: 'Asaas', key: 'Chave de API', where: 'https://docs.asaas.com/docs/chaves-de-api' },
};
const IDS = Object.keys(PROVIDERS) as GatewayProvider[];
const EMPTY = { name: '', provider: 'mercadopago' as GatewayProvider, test: true, key: '', webhook_secret: '' };

function Form({ saved, onClose, onSaved }: { saved: PaymentGateway | null; onClose: () => void; onSaved: () => void }) {
  const id = useId();
  const [form, setForm] = useState(saved ? { name: saved.name, provider: saved.provider, test: saved.test, key: saved.key, webhook_secret: saved.webhook_secret } : EMPTY);
  const provider = PROVIDERS[form.provider];
  const save = useMutation({
    meta: { inlineError: true },
    mutationFn: () => (saved ? gatewaysApi.update(saved.id, form) : gatewaysApi.create(form)),
    onSuccess: () => { onSaved(); onClose(); },
  });
  // A key belongs to one company and one environment.
  const move = (to: { provider: GatewayProvider; test: boolean }) => {
    const back = saved && saved.provider === to.provider && saved.test === to.test;
    setForm({ ...form, ...to, key: back ? saved.key : '', webhook_secret: back ? saved.webhook_secret : '' });
  };

  return (
    <Dialog title={saved ? 'Editar conta de pagamento' : 'Adicionar conta de pagamento'} onClose={onClose}>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        <div>
          <label className="label" htmlFor={`${id}-name`}>Nome da conta</label>
          <input id={`${id}-name`} className="input w-full" maxLength={80} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Ex.: Conta principal" />
          <p className="mt-1 text-xs text-gray-500 dark:text-slate-400">Só você vê. Ajuda a separar as contas quando cada local tem a sua.</p>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="label" htmlFor={`${id}-provider`}>Gateway</label>
            <select id={`${id}-provider`} className="input w-full" value={form.provider} onChange={(e) => move({ provider: e.target.value as GatewayProvider, test: form.test })}>
              {IDS.map((p) => <option key={p} value={p}>{PROVIDERS[p].name}</option>)}
            </select>
          </div>
          <div>
            <label className="label" htmlFor={`${id}-test`}>Ambiente</label>
            <select id={`${id}-test`} className="input w-full" value={form.test ? 'test' : 'live'} onChange={(e) => move({ provider: form.provider, test: e.target.value === 'test' })}>
              <option value="test">Teste, sem dinheiro de verdade</option>
              <option value="live">Produção, dinheiro de verdade</option>
            </select>
          </div>
        </div>
        <div>
          <label className="label" htmlFor={`${id}-key`}>{provider.key}</label>
          <input id={`${id}-key`} type="password" autoComplete="new-password" className="input w-full font-mono text-sm" value={form.key} onFocus={(e) => e.target.select()} onChange={(e) => setForm({ ...form, key: e.target.value })} />
          <p className="mt-1 text-xs text-gray-500 dark:text-slate-400">
            Fica criptografada e não aparece mais. <a className="text-blue-600 dark:text-blue-400 hover:underline" href={provider.where} target="_blank" rel="noreferrer">Onde encontrar</a>
          </p>
          {form.provider === 'mercadopago' && (
            <p className="mt-1 text-xs text-gray-500 dark:text-slate-400">No Mercado Pago, quem define se é teste é a própria chave. Escolha o ambiente igual ao da chave.</p>
          )}
        </div>
        {form.provider === 'mercadopago' && (
          <div>
            <label className="label" htmlFor={`${id}-secret`}>Assinatura secreta do webhook (opcional)</label>
            <input id={`${id}-secret`} type="password" autoComplete="new-password" className="input w-full font-mono text-sm" value={form.webhook_secret} onFocus={(e) => e.target.select()} onChange={(e) => setForm({ ...form, webhook_secret: e.target.value })} />
            <p className="mt-1 text-xs text-gray-500 dark:text-slate-400">Confirma que o aviso de pagamento veio mesmo do Mercado Pago. Pode ficar para quando a venda por Pix for ligada.</p>
          </div>
        )}
        {save.error && <Failure error={save.error} />}
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" className="btn-secondary" onClick={onClose}>Cancelar</button>
          <button className="btn-primary" disabled={form.name.trim().length < 2 || !form.key.trim() || save.isPending}>{save.isPending ? 'Testando a chave…' : 'Salvar e testar'}</button>
        </div>
      </form>
    </Dialog>
  );
}

function Account({ row, onEdit, refresh }: { row: PaymentGateway; onEdit: () => void; refresh: () => void }) {
  const { formatDateTime } = useDateTimeFormat();
  const test = useMutation({ meta: { inlineError: true }, mutationFn: () => gatewaysApi.test(row.id), onSettled: refresh });
  const remove = useMutation({ meta: { inlineError: true }, mutationFn: () => gatewaysApi.remove(row.id), onSuccess: refresh });
  const icon = 'p-2 rounded-lg text-gray-400 hover:bg-gray-100 dark:hover:bg-slate-700';
  return (
    <li className="py-4 first:pt-0 last:pb-0 space-y-2">
      <div className="flex flex-wrap items-start gap-x-3 gap-y-2">
        <div className="min-w-0 flex-1 basis-full sm:basis-0">
          <p className="font-medium text-gray-900 dark:text-white break-words">{row.name}</p>
          <p className="text-xs text-gray-500 dark:text-slate-400 break-words">{PROVIDERS[row.provider].name}{row.account && ` · ${row.account}`}</p>
        </div>
        <span className={clsx('text-xs px-1.5 py-0.5 rounded font-medium', row.test
          ? 'bg-amber-100 dark:bg-amber-900/30 text-amber-800 dark:text-amber-300' : 'bg-blue-100 dark:bg-blue-900/30 text-blue-800 dark:text-blue-300')}>{row.test ? 'Ambiente de teste' : 'Produção'}</span>
        <div className="flex items-center gap-1 -my-1.5">
          <button type="button" className={icon} title="Testar a chave" aria-label={`Testar a chave de ${row.name}`} disabled={test.isPending} onClick={() => test.mutate()}><RefreshCw className={clsx('w-4 h-4', test.isPending && 'animate-spin')} /></button>
          <button type="button" className={icon} title="Editar" aria-label={`Editar ${row.name}`} onClick={onEdit}><Pencil className="w-4 h-4" /></button>
          <button type="button" className={clsx(icon, 'hover:text-red-600')} title="Remover" aria-label={`Remover ${row.name}`} disabled={remove.isPending}
            onClick={() => { if (confirm('Remover esta conta? A chave é apagada do painel. Nada muda na sua conta do gateway.')) remove.mutate(); }}><Trash2 className="w-4 h-4" /></button>
        </div>
      </div>
      {row.check_error
        ? <Failure>{row.check_error}</Failure>
        : row.checked_at && <p className="text-xs text-green-600 dark:text-green-400">A chave funcionou em {formatDateTime(row.checked_at)}.</p>}
      {(test.error || remove.error) && <Failure error={test.error ?? remove.error} />}
    </li>
  );
}

/** Settings → Payment gateway: the accounts that will receive the guests' Pix. */
export default function GatewaySettings() {
  const qc = useQueryClient();
  const [editing, setEditing] = useState<PaymentGateway | 'new' | null>(null);
  const { data: rows, isError } = useQuery({ queryKey: ['payment-gateways'], queryFn: () => gatewaysApi.list().then((r) => r.data) });
  const refresh = () => { void qc.invalidateQueries({ queryKey: ['payment-gateways'] }); };
  if (isError) return <Failure>Não foi possível carregar as contas de pagamento.</Failure>;
  if (!rows) return null;
  return (
    <div className="max-w-3xl space-y-4">
      <Section icon={CreditCard} title="Gateway de Pagamento" hint="onde cai o dinheiro do Wi-Fi de visitantes" action={
        <button type="button" className="btn-primary text-sm flex items-center gap-1.5" onClick={() => setEditing('new')}><Plus className="w-4 h-4" />Adicionar conta</button>
      }>
        <p className="text-sm text-gray-600 dark:text-slate-300">
          O dinheiro vai direto para a sua conta no gateway e nunca passa pelo iTiger. A venda por Pix ainda não está disponível: por enquanto, aqui você só guarda e testa a chave.
        </p>
        {rows.length === 0
          ? <p className="text-sm text-gray-500 dark:text-slate-400">Nenhuma conta cadastrada. Comece pelo ambiente de teste.</p>
          : <ul className="divide-y divide-gray-100 dark:divide-slate-700/50">{rows.map((row) => <Account key={row.id} row={row} onEdit={() => setEditing(row)} refresh={refresh} />)}</ul>}
      </Section>
      {editing && <Form saved={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onSaved={refresh} />}
    </div>
  );
}
