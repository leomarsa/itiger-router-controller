import { useId, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { Download, Search, Trash2 } from 'lucide-react';
import { guestPortalApi, type GuestAddress, type GuestData, type GuestDataRequest, type GuestRecord } from '../../services/api';
import { useDateTimeFormat } from '../../hooks/useDateTimeFormat';
import { usePaging } from '../../hooks/usePaging';
import { viewOf } from '../../utils/pages';
import { addressLine, daysLeft, formatCpf, formatMobile, recordText } from '../../utils/guestPortal';
import { money } from '../../utils/plans';
import { PaymentBadge } from '../hotspot/PaymentBadge';
import { accessName, DataOf, LeftOf, OnlineTime, UsageBadge } from '../hotspot/UsageParts';
import { span } from '../../utils/usage';
import Pager from '../common/Pager';
import { Dialog, errorText, Failure, Section } from './parts';

const KINDS: Record<string, string> = { voucher: 'Voucher', free: 'Grátis', pix: 'Pix', pay: 'Tempo para pagar' };
const REQUESTS: Record<GuestDataRequest['kind'], string> = {
  acesso: 'Ver os dados', correcao: 'Corrigir os dados', exclusao: 'Apagar os dados', outro: 'Outro assunto',
};
const TH = 'px-4 py-2.5 text-left text-xs font-semibold text-gray-500 dark:text-slate-400 uppercase';
const TD = 'px-4 py-2.5 text-sm text-gray-700 dark:text-slate-300 whitespace-nowrap';

export default function PortalRegistrations({ deviceId }: { deviceId: number }) {
  const id = useId();
  const { formatDateTime } = useDateTimeFormat();
  const [typed, setTyped] = useState('');
  const [cpf, setCpf] = useState('');
  const [open, setOpen] = useState<number | null>(null);
  const paging = usePaging(`${deviceId} ${cpf}`);
  const at = { page: paging.page, size: paging.size };
  const list = useQuery({
    queryKey: ['guest-registrations', deviceId, cpf, at], retry: false, refetchOnWindowFocus: false, gcTime: 0,
    // Turning a page keeps the one on the screen meanwhile; another router or CPF does not.
    placeholderData: (last, asked) => (asked?.queryKey[1] === deviceId && asked.queryKey[2] === cpf ? last : undefined),
    queryFn: () => guestPortalApi.search(deviceId, { ...(cpf && { cpf }), ...at }).then((r) => r.data),
  });
  const rows = list.data?.rows ?? [];
  const find = (value: string) => { setTyped(formatCpf(value)); setCpf(value); };

  return (
    <div className="space-y-5">
      <Requests deviceId={deviceId} onFind={find} />
      <div className="card overflow-hidden">
        <form className="p-4 flex flex-wrap items-end gap-2 border-b border-gray-200 dark:border-slate-700" onSubmit={(e) => { e.preventDefault(); setCpf(typed.replace(/\D/g, '')); }}>
          <div className="mr-auto">
            <h3 className="text-sm font-semibold text-gray-900 dark:text-white">Visitantes cadastrados</h3>
            <p className="text-xs text-gray-500 dark:text-slate-400">Cada consulta fica registrada na auditoria, com o seu usuário.</p>
          </div>
          <div>
            <label className="label" htmlFor={`${id}-cpf`}>Buscar por CPF</label>
            <input id={`${id}-cpf`} className="input w-44" inputMode="numeric" autoComplete="off" maxLength={14} placeholder="000.000.000-00" value={typed} onChange={(e) => setTyped(e.target.value)} />
          </div>
          <button className="btn-secondary flex items-center gap-1.5"><Search className="w-4 h-4" />Buscar</button>
          {cpf && <button type="button" className="btn-secondary" onClick={() => find('')}>Mostrar todos</button>}
        </form>
        {list.error ? <div className="p-5"><Failure>{errorText(list.error, 'Não foi possível abrir os cadastros.')}</Failure></div>
          : list.isLoading ? <p className="p-6 text-center text-sm text-gray-500 dark:text-slate-400">Carregando…</p>
          : rows.length === 0 ? <p className="p-6 text-center text-sm text-gray-500 dark:text-slate-400">{cpf ? 'Nenhum cadastro com esse CPF.' : 'Nenhum visitante cadastrado ainda.'}</p>
          : (
            <div className="relative overflow-x-auto">
              <table className="w-full">
                <thead className="bg-gray-50 dark:bg-slate-800/40 border-b border-gray-200 dark:border-slate-700">
                  <tr><th className={TH}>Visitante</th><th className={TH}>CPF</th><th className={TH}>Acesso</th><th className={TH}>Último acesso</th><th className={TH}><span className="sr-only">Ações</span></th></tr>
                </thead>
                <tbody className="divide-y divide-gray-100 dark:divide-slate-700/50">
                  {rows.map((r) => (
                    <tr key={r.id}>
                      <td className={clsx(TD, 'font-medium')}>
                        <span className={clsx('inline-block w-2 h-2 rounded-full mr-2', r.online ? 'bg-green-500' : 'bg-gray-300 dark:bg-slate-600')} aria-hidden />
                        {r.name}<span className="sr-only">{r.online ? ' (online)' : ''}</span>
                      </td>
                      <td className={clsx(TD, 'tabular-nums')}>{r.cpf}</td>
                      <td className={TD}>{r.kind ? KINDS[r.kind] ?? r.kind : 'Não entrou'}</td>
                      <td className={TD}>{formatDateTime(r.last_access_at)}</td>
                      <td className={clsx(TD, 'text-right')}><button className="text-blue-600 dark:text-blue-400 hover:underline" aria-label={`Abrir o cadastro de ${r.name}`} onClick={() => setOpen(r.id)}>Abrir</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        {list.data && <Pager {...paging} view={viewOf(list.data.total, list.data.page, paging.size)} total={list.data.total} label="Páginas da lista de cadastros" />}
      </div>
      {open !== null && <RecordDialog deviceId={deviceId} id={open} onClose={() => setOpen(null)} />}
    </div>
  );
}

// ─── One registration ────────────────────────────────────────────────────────

export function RecordDialog({ deviceId, id, onClose }: { deviceId: number; id: number; onClose: () => void }) {
  const qc = useQueryClient();
  const { formatDateTime } = useDateTimeFormat();
  const [editing, setEditing] = useState(false);
  const { data, error } = useQuery({
    queryKey: ['guest-registration', deviceId, id], queryFn: () => guestPortalApi.record(deviceId, id).then((r) => r.data),
    retry: false, refetchOnWindowFocus: false, gcTime: 0,
  });
  const erase = useMutation({
    meta: { inlineError: true }, mutationFn: () => guestPortalApi.erase(deviceId, id),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ['guest-registrations', deviceId] }); void qc.invalidateQueries({ queryKey: ['guest-portal', deviceId] }); onClose(); },
  });
  const download = (r: GuestRecord) => {
    const url = URL.createObjectURL(new Blob([`\ufeff${recordText(r, formatDateTime)}`], { type: 'text/plain;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url; a.download = `cadastro-${r.id}.txt`; a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
  };

  return (
    <Dialog title={data?.data.name ?? 'Cadastro'} onClose={onClose}>
      {error && <Failure>{errorText(error, 'Não foi possível abrir o cadastro.')}</Failure>}
      {data && editing && (
        <CorrectForm deviceId={deviceId} record={data} onCancel={() => setEditing(false)} onSaved={() => {
          setEditing(false);
          void qc.invalidateQueries({ queryKey: ['guest-registration', deviceId, id] });
          void qc.invalidateQueries({ queryKey: ['guest-registrations', deviceId] });
        }} />
      )}
      {data && !editing && (
        <>
          <dl className="grid sm:grid-cols-2 gap-x-6 gap-y-3 text-sm">
            {([
              ['CPF', formatCpf(data.data.cpf)], ['Celular', formatMobile(data.data.phone)],
              ...(data.data.email ? [['E-mail', data.data.email]] : []),
              ...(data.data.address ? [['Endereço', addressLine(data.data.address)]] : []),
              ['Aceitou os termos em', formatDateTime(data.accepted_at)],
              ['Versão dos textos', data.text ? formatDateTime(data.text.created_at) : '—'],
              ['Último acesso', formatDateTime(data.last_access_at)],
            ] as [string, string][]).map(([k, v]) => (
              <div key={k}><dt className="text-xs text-gray-500 dark:text-slate-400">{k}</dt><dd className="text-gray-900 dark:text-white break-words">{v}</dd></div>
            ))}
          </dl>
          {data.usage.length > 0 && (
            <div>
              <h3 className="text-sm font-semibold text-gray-900 dark:text-white mb-1">Uso dos acessos</h3>
              <ul className="rounded-lg border border-gray-200 dark:border-slate-700 divide-y divide-gray-100 dark:divide-slate-700/50 max-h-80 overflow-y-auto text-sm text-gray-700 dark:text-slate-300">
                {data.usage.map((u) => (
                  <li key={u.id} className="px-4 py-3 space-y-2">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1"><span className="font-medium text-gray-900 dark:text-white">{accessName(u)}</span><UsageBadge state={u.state} /><span className="font-mono text-xs sm:ml-auto">{u.code}</span></div>
                    <dl className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                      <div><dt className="text-xs text-gray-500 dark:text-slate-400">Tempo online</dt><dd><OnlineTime usage={u} /></dd></div>
                      <div><dt className="text-xs text-gray-500 dark:text-slate-400">Consumo</dt><dd><DataOf down={u.downloaded} up={u.uploaded} /></dd></div>
                      <div className="max-sm:col-span-2"><dt className="text-xs text-gray-500 dark:text-slate-400">Quanto falta</dt><dd><LeftOf usage={u} /></dd></div>
                    </dl>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {data.purchases.length > 0 && (
            <div>
              <h3 className="text-sm font-semibold text-gray-900 dark:text-white mb-1">Compras</h3>
              <ul className="rounded-lg border border-gray-200 dark:border-slate-700 divide-y divide-gray-100 dark:divide-slate-700/50 max-h-64 overflow-y-auto text-sm text-gray-700 dark:text-slate-300">
                {data.purchases.map((p) => (
                  <li key={p.id} className="px-4 py-2.5 flex flex-wrap items-center gap-x-3 gap-y-1">
                    <span className="font-medium text-gray-900 dark:text-white">{p.plan}</span><PaymentBadge payment={p} />
                    <span className="ml-auto tabular-nums font-medium">{money(p.amount_cents)}</span>
                    <span className="basis-full text-xs text-gray-500 dark:text-slate-400">{[formatDateTime(p.paid_at ?? p.created_at), p.code].filter(Boolean).join(' · ')}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <div>
            <h3 className="text-sm font-semibold text-gray-900 dark:text-white mb-1">Conexões</h3>
            <p className="text-xs text-gray-500 dark:text-slate-400 mb-2">Data, duração, consumo, aparelho e endereço na rede. Os sites visitados não são registrados.</p>
            {data.connections.length === 0 ? <p className="text-sm text-gray-500 dark:text-slate-400">Nenhuma conexão registrada.</p> : (
              <div className="overflow-auto max-h-64 rounded-lg border border-gray-200 dark:border-slate-700">
                <table className="w-full">
                  <thead className="bg-gray-50 dark:bg-slate-800"><tr><th className={TH}>Início</th><th className={TH}>Fim</th><th className={TH}>Duração</th><th className={TH}>Consumo</th><th className={TH}>IP</th><th className={TH}>Aparelho</th></tr></thead>
                  <tbody className="divide-y divide-gray-100 dark:divide-slate-700/50">
                    {data.connections.map((c) => (
                      <tr key={`${c.started_at} ${c.mac}`}><td className={TD}>{formatDateTime(c.started_at)}</td><td className={TD}>{c.ended_at ? formatDateTime(c.ended_at) : 'Online'}</td><td className={TD}>{span((new Date(c.last_seen_at).getTime() - new Date(c.started_at).getTime()) / 1000)}</td><td className={TD}><DataOf down={c.downloaded} up={c.uploaded} /></td><td className={TD}>{c.ip}</td><td className={TD}>{c.mac}</td></tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
          {erase.error && <Failure>{errorText(erase.error, 'Não foi possível apagar.')}</Failure>}
          <div className="flex flex-wrap gap-2">
            <button className="btn-secondary flex items-center gap-1.5" onClick={() => download(data)}><Download className="w-4 h-4" />Baixar para entregar ao visitante</button>
            <button className="btn-secondary" onClick={() => setEditing(true)}>Corrigir</button>
            <button className="btn-danger flex items-center gap-1.5 sm:ml-auto" disabled={erase.isPending} onClick={() => {
              if (window.confirm('Apagar este cadastro e o histórico de conexões dele? Não dá para desfazer. Se houver ordem da Justiça para guardar os dados, não apague.')) erase.mutate();
            }}><Trash2 className="w-4 h-4" />Apagar</button>
          </div>
        </>
      )}
    </Dialog>
  );
}

const NO_ADDRESS: GuestAddress = { postal_code: '', street: '', number: '', district: '', city: '', region: '' };
const ADDRESS_FIELDS: [keyof GuestAddress, string][] = [
  ['postal_code', 'CEP'], ['street', 'Rua'], ['number', 'Número'], ['district', 'Bairro'], ['city', 'Cidade'], ['region', 'Estado'],
];

function CorrectForm({ deviceId, record, onCancel, onSaved }: { deviceId: number; record: GuestRecord; onCancel: () => void; onSaved: () => void }) {
  const id = useId();
  const [form, setForm] = useState<GuestData & { address: GuestAddress }>({ ...record.data, address: record.data.address ?? NO_ADDRESS });
  const save = useMutation({ meta: { inlineError: true }, mutationFn: () => guestPortalApi.correct(deviceId, record.id, form), onSuccess: onSaved });
  return (
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
      <div className="grid sm:grid-cols-2 gap-3">
        {([['name', 'Nome completo'], ['cpf', 'CPF'], ['phone', 'Celular']] as const).map(([key, label]) => (
          <div key={key}><label className="label" htmlFor={`${id}-${key}`}>{label}</label>
            <input id={`${id}-${key}`} className="input w-full" value={form[key]} onChange={(e) => setForm({ ...form, [key]: e.target.value })} /></div>
        ))}
        {ADDRESS_FIELDS.map(([key, label]) => (
          <div key={key}><label className="label" htmlFor={`${id}-${key}`}>{label}</label>
            <input id={`${id}-${key}`} className="input w-full" value={form.address[key]} onChange={(e) => setForm({ ...form, address: { ...form.address, [key]: e.target.value } })} /></div>
        ))}
      </div>
      {save.error && <Failure>{errorText(save.error, 'Não foi possível salvar.')}</Failure>}
      <div className="flex gap-2">
        <button className="btn-primary" disabled={save.isPending}>{save.isPending ? 'Salvando…' : 'Salvar correção'}</button>
        <button type="button" className="btn-secondary" onClick={onCancel}>Cancelar</button>
      </div>
    </form>
  );
}

// ─── Requests from guests ────────────────────────────────────────────────────

function Requests({ deviceId, onFind }: { deviceId: number; onFind: (cpf: string) => void }) {
  const [closed, setClosed] = useState(false);
  const { data, error } = useQuery({
    queryKey: ['guest-data-requests', deviceId], queryFn: () => guestPortalApi.requests(deviceId).then((r) => r.data), retry: false, refetchOnWindowFocus: false, gcTime: 0,
  });
  const waiting = data?.filter((r) => !r.closed_at) ?? [];
  const answered = data?.filter((r) => r.closed_at) ?? [];
  return (
    <Section title="Pedidos sobre dados pessoais" note="Vêm da página Meus dados. A lei dá 15 dias para responder. Antes de entregar ou apagar, confirme que o pedido é da própria pessoa.">
      {error && <Failure>{errorText(error, 'Não foi possível abrir os pedidos.')}</Failure>}
      {data && waiting.length === 0 && <p className="text-sm text-gray-500 dark:text-slate-400">Nenhum pedido esperando resposta.</p>}
      {[...waiting, ...(closed ? answered : [])].map((r) => <Request key={r.id} deviceId={deviceId} request={r} onFind={onFind} />)}
      {answered.length > 0 && (
        <button className="text-sm text-blue-600 dark:text-blue-400 hover:underline" onClick={() => setClosed(!closed)}>
          {closed ? 'Esconder respondidos' : `Mostrar respondidos (${answered.length})`}
        </button>
      )}
    </Section>
  );
}

function Request({ deviceId, request: r, onFind }: { deviceId: number; request: GuestDataRequest; onFind: (cpf: string) => void }) {
  const id = useId();
  const qc = useQueryClient();
  const { formatDateTime } = useDateTimeFormat();
  const [answer, setAnswer] = useState('');
  const close = useMutation({
    meta: { inlineError: true }, mutationFn: () => guestPortalApi.answer(deviceId, r.id, answer),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ['guest-data-requests', deviceId] }); void qc.invalidateQueries({ queryKey: ['guest-portal', deviceId] }); },
  });
  const left = daysLeft(r.due_at);
  return (
    <article className="rounded-lg border border-gray-200 dark:border-slate-700 p-4 space-y-2 text-sm text-gray-700 dark:text-slate-300">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <strong className="text-gray-900 dark:text-white">{REQUESTS[r.kind]}</strong>
        <span className="text-xs text-gray-500 dark:text-slate-400">{`Protocolo ${r.protocol}, ${formatDateTime(r.created_at)}`}</span>
        {!r.closed_at && (
          <span className={clsx('sm:ml-auto text-xs font-medium', left < 0 ? 'text-red-600 dark:text-red-400' : left <= 5 ? 'text-amber-700 dark:text-amber-400' : 'text-gray-600 dark:text-slate-300')}>
            {left < 0 ? 'Prazo vencido' : left === 0 ? 'Vence hoje' : left === 1 ? 'Falta 1 dia' : `Faltam ${left} dias`}
          </span>
        )}
      </div>
      <p className="break-words">{`${r.data.name}, CPF ${formatCpf(r.data.cpf)}. Responder em: ${r.data.contact}`}</p>
      {r.data.message && <p className="whitespace-pre-line break-words">{r.data.message}</p>}
      {r.closed_at ? <p className="text-xs text-gray-500 dark:text-slate-400 break-words">{`Respondido por ${r.closed_by ?? ''} em ${formatDateTime(r.closed_at)}: ${r.answer ?? ''}`}</p> : (
        <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); close.mutate(); }}>
          <button type="button" className="text-blue-600 dark:text-blue-400 hover:underline" onClick={() => onFind(r.data.cpf)}>Achar o cadastro desta pessoa</button>
          <label className="label" htmlFor={`${id}-answer`}>O que você fez e respondeu ao visitante</label>
          <textarea id={`${id}-answer`} className="input w-full" rows={2} maxLength={1000} value={answer} onChange={(e) => setAnswer(e.target.value)} />
          <p className="text-xs text-gray-500 dark:text-slate-400">O sistema não manda esta resposta: fale com a pessoa pelo contato acima.</p>
          {close.error && <Failure>{errorText(close.error, 'Não foi possível salvar.')}</Failure>}
          <button className="btn-secondary" disabled={close.isPending || answer.trim().length < 3}>Marcar como respondido</button>
        </form>
      )}
    </article>
  );
}
