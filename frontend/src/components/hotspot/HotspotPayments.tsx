import { useDeferredValue, useId, useState } from 'react';
import { keepPreviousData, useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { Download, RefreshCw, Search } from 'lucide-react';
import { paymentsApi, type HotspotPayment, type PaymentFilter, type PaymentState } from '../../services/api';
import type { Device } from '../../types';
import { useDateTimeFormat } from '../../hooks/useDateTimeFormat';
import { paymentsCsv, periodStart, type Period } from '../../utils/payments';
import { money } from '../../utils/plans';
import { RecordDialog } from '../guestPortal/PortalRegistrations';
import { Dialog, errorText, Failure } from '../guestPortal/parts';
import { PaymentBadge, STATE_LABELS } from './PaymentBadge';

const PERIODS: Record<Period, string> = { today: 'Hoje', 7: 'Últimos 7 dias', 30: 'Últimos 30 dias', month: 'Este mês', all: 'Desde o início' };
const TH = 'px-4 py-2.5 text-left text-xs font-semibold text-gray-500 dark:text-slate-400 uppercase whitespace-nowrap';
const TD = 'px-4 py-2.5 text-sm text-gray-700 dark:text-slate-300 align-top';
const KEY = ['hotspot-payments'];

/** Guest Wi-Fi, Payments: every Pix sale, what came in and what was given back. */
export default function HotspotPayments({ routers }: { routers: Device[] }) {
  const id = useId();
  const { formatDateTime } = useDateTimeFormat();
  const [period, setPeriod] = useState<Period>('30');
  const [state, setState] = useState<PaymentState | ''>('');
  const [router, setRouter] = useState<number | null>(null);
  const [text, setText] = useState('');
  const [test, setTest] = useState(false);
  const [open, setOpen] = useState<HotspotPayment | null>(null);
  const [record, setRecord] = useState<HotspotPayment | null>(null);
  const looking = useDeferredValue(text.trim());
  const filter: PaymentFilter = { from: periodStart(period), state, device_id: router, text: looking, test };

  const { data, error, isFetching, refetch, hasNextPage, fetchNextPage } = useInfiniteQuery({
    queryKey: [...KEY, filter], initialPageParam: undefined as number | undefined, placeholderData: keepPreviousData, refetchInterval: 30_000,
    queryFn: ({ pageParam }) => paymentsApi.search({ ...filter, before: pageParam }).then((r) => r.data),
    getNextPageParam: (last) => (last.more ? last.rows[last.rows.length - 1]?.id : undefined),
  });
  const file = useMutation({
    meta: { inlineError: true }, mutationFn: () => paymentsApi.search({ ...filter, all: true }).then((r) => r.data.rows),
    onSuccess: (rows) => {
      const head = ['Número', 'Criado em', 'Pago em', 'Situação', 'Roteador', 'Plano', 'Valor (R$)', 'Devolvido (R$)', 'Conta', 'Código no gateway'];
      const csv = paymentsCsv(rows, head, (p) => STATE_LABELS[p.state], formatDateTime);
      const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
      const a = document.createElement('a');
      a.href = url; a.download = `pagamentos-${new Date().toISOString().slice(0, 10)}.csv`; a.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
    },
  });
  if (error && !data) return <div className="card p-5"><Failure>{errorText(error, 'Não foi possível carregar os pagamentos.')}</Failure></div>;
  if (!data) return null;
  const rows = data.pages.flatMap((p) => p.rows);
  const { totals } = data.pages[0]!;
  const select = 'input w-full';

  return (
    <div className="space-y-4">
      <div className="grid sm:grid-cols-3 gap-4">
        <Total name="Recebido" value={money(totals.paid_cents - totals.refunded_cents)} note="Sem descontar a taxa do gateway." />
        <Total name="Vendas pagas" value={String(totals.paid)} note={totals.pending === 1 ? '1 aguardando pagamento' : `${totals.pending} aguardando pagamento`} />
        <Total name="Devolvido" value={money(totals.refunded_cents)} note="A devolução é feita no site do gateway." />
      </div>
      <div className="card overflow-hidden">
        <div className="p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 border-b border-gray-200 dark:border-slate-700">
          <div>
            <label className="label" htmlFor={`${id}-period`}>Período</label>
            <select id={`${id}-period`} className={select} value={period} onChange={(e) => setPeriod(e.target.value as Period)}>
              {(['today', '7', '30', 'month', 'all'] as Period[]).map((p) => <option key={p} value={p}>{PERIODS[p]}</option>)}
            </select>
          </div>
          <div>
            <label className="label" htmlFor={`${id}-state`}>Situação</label>
            <select id={`${id}-state`} className={select} value={state} onChange={(e) => setState(e.target.value as PaymentState | '')}>
              <option value="">Todas</option>
              {(Object.keys(STATE_LABELS) as PaymentState[]).map((s) => <option key={s} value={s}>{STATE_LABELS[s]}</option>)}
            </select>
          </div>
          <div>
            <label className="label" htmlFor={`${id}-router`}>Roteador</label>
            <select id={`${id}-router`} className={select} value={router ?? ''} onChange={(e) => setRouter(Number(e.target.value) || null)}>
              <option value="">Todos os roteadores</option>
              {routers.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
            </select>
          </div>
          <div>
            <label className="label" htmlFor={`${id}-test`}>Vendas</label>
            <select id={`${id}-test`} className={select} value={test ? 'test' : 'real'} onChange={(e) => setTest(e.target.value === 'test')}>
              <option value="real">De verdade</option>
              <option value="test">De teste</option>
            </select>
          </div>
          <div>
            <label className="label" htmlFor={`${id}-text`}>Buscar</label>
            <div className="relative">
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" aria-hidden />
              <input id={`${id}-text`} className="input w-full pl-9" autoComplete="off" placeholder="Número ou código" value={text} onChange={(e) => setText(e.target.value)} />
            </div>
          </div>
        </div>
        <div className="px-4 py-3 flex flex-wrap items-center justify-end gap-2 border-b border-gray-200 dark:border-slate-700">
          <button className="btn-secondary flex items-center gap-1.5" disabled={isFetching} onClick={() => void refetch()}><RefreshCw className={clsx('w-4 h-4', isFetching && 'animate-spin')} />Atualizar</button>
          <button className="btn-secondary flex items-center gap-1.5" disabled={rows.length === 0 || file.isPending} onClick={() => file.mutate()}><Download className="w-4 h-4" />Baixar planilha</button>
        </div>
        {(file.error || error) && <div className="p-4"><Failure>{errorText(file.error ?? error, 'Não foi possível carregar os pagamentos.')}</Failure></div>}

        {rows.length === 0 ? (
          <div className="p-8 text-center text-sm text-gray-500 dark:text-slate-400 space-y-2">
            <p>Nenhuma venda com esses filtros.</p>
            {totals.others > 0 && (
              <button className="text-blue-600 dark:text-blue-400 hover:underline" onClick={() => setTest(!test)}>
                {test ? `Ver as vendas com dinheiro de verdade (${totals.others})` : `Ver as vendas de teste (${totals.others})`}
              </button>
            )}
          </div>
        ) : (
          <>
            <div className="relative overflow-x-auto max-md:hidden">
              <table className="w-full">
                <thead className="bg-gray-50 dark:bg-slate-800/40 border-b border-gray-200 dark:border-slate-700">
                  <tr><th className={TH}>Criado em</th><th className={TH}>Número</th><th className={TH}>Plano</th><th className={TH}>Roteador</th><th className={TH}>Situação</th><th className={clsx(TH, 'text-right')}>Valor</th><th className={TH}><span className="sr-only">Ações</span></th></tr>
                </thead>
                <tbody className="divide-y divide-gray-100 dark:divide-slate-700/50">
                  {rows.map((p) => (
                    <tr key={p.id}>
                      <td className={clsx(TD, 'whitespace-nowrap')}>{formatDateTime(p.created_at)}</td>
                      <td className={clsx(TD, 'font-mono')}>{p.number}</td>
                      <td className={clsx(TD, 'break-words')}>{p.plan}</td>
                      <td className={clsx(TD, 'break-words')}>{p.place}</td>
                      <td className={TD}><PaymentBadge payment={p} /></td>
                      <td className={clsx(TD, 'text-right tabular-nums font-medium whitespace-nowrap')}>{money(p.amount_cents)}</td>
                      <td className={clsx(TD, 'text-right')}><Open payment={p} onOpen={setOpen} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <ul className="md:hidden divide-y divide-gray-100 dark:divide-slate-700/50">
              {rows.map((p) => (
                <li key={p.id} className="p-4 space-y-1.5 text-sm text-gray-700 dark:text-slate-300">
                  <div className="flex items-start justify-between gap-3"><span className="font-medium text-gray-900 dark:text-white min-w-0 break-words">{p.plan}</span><span className="tabular-nums font-medium whitespace-nowrap">{money(p.amount_cents)}</span></div>
                  <div className="flex items-center justify-between gap-3"><span className="min-w-0 break-words">{p.place}</span><PaymentBadge payment={p} /></div>
                  <div className="flex items-center justify-between gap-3"><span className="text-xs text-gray-500 dark:text-slate-400">{`${formatDateTime(p.created_at)} · ${p.number}`}</span><Open payment={p} onOpen={setOpen} /></div>
                </li>
              ))}
            </ul>
          </>
        )}
        {hasNextPage && <div className="p-3 text-center border-t border-gray-200 dark:border-slate-700"><button className="btn-secondary" disabled={isFetching} onClick={() => void fetchNextPage()}>Mostrar mais</button></div>}
      </div>
      {open && <PaymentDialog payment={open} onClose={() => setOpen(null)} onRecord={() => { setRecord(open); setOpen(null); }} />}
      {record?.device_id && record.registration_id && <RecordDialog deviceId={record.device_id} id={record.registration_id} onClose={() => setRecord(null)} />}
    </div>
  );
}

const Total = ({ name, value, note }: { name: string; value: string; note: string }) => (
  <div className="card p-4">
    <p className="text-sm text-gray-500 dark:text-slate-400">{name}</p>
    <p className="text-2xl font-bold tabular-nums text-gray-900 dark:text-white">{value}</p>
    <p className="text-xs text-gray-500 dark:text-slate-400">{note}</p>
  </div>
);

const Open = ({ payment, onOpen }: { payment: HotspotPayment; onOpen: (p: HotspotPayment) => void }) => (
  <button className="text-blue-600 dark:text-blue-400 hover:underline" aria-label={`Abrir a venda ${payment.number}`} onClick={() => onOpen(payment)}>Abrir</button>
);

const WHATSAPP = { waiting: 'Aguardando envio', sent: 'Enviado', failed: 'Não foi possível enviar' };

function PaymentDialog({ payment, onClose, onRecord }: { payment: HotspotPayment; onClose: () => void; onRecord: () => void }) {
  const qc = useQueryClient();
  const { formatDateTime } = useDateTimeFormat();
  const check = useMutation({
    meta: { inlineError: true }, mutationFn: () => paymentsApi.check(payment.id).then((r) => r.data),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: KEY }); },
  });
  const p = check.data ?? payment;
  const access = !p.paid_at ? null : p.delivered_at ? p.code : 'Esperando o roteador responder';
  return (
    <Dialog title={`Venda ${p.number}`} onClose={onClose}>
      <div className="flex flex-wrap items-center gap-3"><span className="text-2xl font-bold tabular-nums text-gray-900 dark:text-white">{money(p.amount_cents)}</span><PaymentBadge payment={p} />{p.test && <span className="text-xs text-gray-500 dark:text-slate-400">Venda de teste, sem dinheiro de verdade</span>}</div>
      <dl className="grid sm:grid-cols-2 gap-x-6 gap-y-3 text-sm">
        {([
          ['Plano', p.plan], ['Roteador', p.place], ['Criado em', formatDateTime(p.created_at)], ['Pago em', p.paid_at && formatDateTime(p.paid_at)],
          ['Devolvido', p.refunded_cents > 0 && money(p.refunded_cents)], ['Código de acesso', access], ['WhatsApp', p.whatsapp && WHATSAPP[p.whatsapp]],
          ['Conta', p.gateway], ['Código no gateway', p.external_id],
        ] as [string, string | null | false][]).filter(([, v]) => v).map(([k, v]) => (
          <div key={k}><dt className="text-xs text-gray-500 dark:text-slate-400">{k}</dt><dd className="text-gray-900 dark:text-white break-all">{v}</dd></div>
        ))}
      </dl>
      {p.refunded_cents > 0 && <p className="text-sm text-gray-600 dark:text-slate-300">A devolução não corta o acesso. Se precisar, encerre em Usuários online ou exclua o voucher no roteador.</p>}
      {check.isSuccess && <p role="status" className="text-sm text-green-700 dark:text-green-400">Situação conferida agora no gateway.</p>}
      {check.error && <Failure>{errorText(check.error, 'Não foi possível conferir agora.')}</Failure>}
      <div className="flex flex-wrap gap-2">
        {p.external_id && (p.state === 'paid' || p.state === 'pending' || p.state === 'expired') && <button className="btn-secondary flex items-center gap-1.5" disabled={check.isPending} onClick={() => check.mutate()}><RefreshCw className={clsx('w-4 h-4', check.isPending && 'animate-spin')} />Conferir no gateway</button>}
        {p.registration_id && p.device_id ? <button className="btn-secondary" onClick={onRecord}>Ver o cadastro</button>
          : <p className="text-sm text-gray-500 dark:text-slate-400 self-center">O cadastro deste visitante já foi apagado.</p>}
      </div>
    </Dialog>
  );
}
