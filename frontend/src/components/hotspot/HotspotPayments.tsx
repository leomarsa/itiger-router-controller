import { useDeferredValue, useId, useState } from 'react';
import { keepPreviousData, useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { Download, RefreshCw, Search, X } from 'lucide-react';
import { paymentsApi, type HotspotPayment, type PaymentFilter, type PaymentState } from '../../services/api';
import type { Device } from '../../types';
import { useDateTimeFormat } from '../../hooks/useDateTimeFormat';
import { usePaging } from '../../hooks/usePaging';
import { viewOf } from '../../utils/pages';
import { CSV_HEAD, netOf, paymentsCsv, saveCsv } from '../../utils/payments';
import { money } from '../../utils/plans';
import Pager from '../common/Pager';
import { RecordDialog } from '../guestPortal/PortalRegistrations';
import { Dialog, errorText, Failure } from '../guestPortal/parts';
import { PaymentBadge, STATE_LABELS } from './PaymentBadge';
import PaymentsOverview from './PaymentsOverview';
import { SalesFilterBar, type SalesFilter } from './SalesFilter';

const TH = 'px-4 py-2.5 text-left text-xs font-semibold text-ink-3 uppercase whitespace-nowrap';
const TD = 'px-4 py-2.5 text-sm text-ink-2 align-top';
const KEY = ['hotspot-payments'];

/** Guest Wi-Fi, Payments: every Pix sale, what came in and what was given back. */
export default function HotspotPayments({ routers, sales }: { routers: Device[]; sales: SalesFilter }) {
  const id = useId();
  const { formatDateTime } = useDateTimeFormat();
  const [state, setState] = useState<PaymentState | ''>('');
  const [text, setText] = useState('');
  const [open, setOpen] = useState<HotspotPayment | null>(null);
  const [record, setRecord] = useState<HotspotPayment | null>(null);
  const looking = useDeferredValue(text.trim());
  const { filter: period, span, bucket, router, test, setTest, chosen } = sales;
  const filter: PaymentFilter | null = period && { from: period.from, to: period.to, state, device_id: router, text: looking, test };
  const paging = usePaging(JSON.stringify([chosen, state, looking]));
  const at = { page: paging.page, size: paging.size };

  // It asks again by itself: whoever sells wants to see the payment come in.
  const live = { enabled: !!filter, placeholderData: keepPreviousData, refetchInterval: 15_000 };
  const overview = useQuery({
    queryKey: [...KEY, 'overview', chosen, bucket], ...live,
    // What it was asked for stays with the answer: the chart must not draw one period's dates over another's numbers.
    queryFn: () => paymentsApi.overview(period!).then((r) => ({ ...r.data, span: span!, bucket })),
  });
  const list = useQuery({ queryKey: [...KEY, 'list', chosen, state, looking, at], ...live, queryFn: () => paymentsApi.search({ ...filter!, ...at }).then((r) => r.data) });
  const file = useMutation({
    meta: { inlineError: true }, mutationFn: () => paymentsApi.search({ ...filter!, all: true }).then((r) => r.data.rows),
    onSuccess: (rows) => saveCsv(paymentsCsv(rows, CSV_HEAD, (p) => STATE_LABELS[p.state], formatDateTime), 'pagamentos'),
  });
  const error = file.error ?? overview.error ?? list.error;
  const isFetching = overview.isFetching || list.isFetching;
  const rows = list.data?.rows ?? [];
  const waiting = overview.data?.states.find((s) => s.name === 'pending')?.count ?? 0;
  const made = overview.data?.states.length ?? 0;

  return (
    <div className="space-y-4">
      <SalesFilterBar sales={sales} routers={routers}>
        <button className="btn-secondary flex items-center gap-1.5" disabled={isFetching || !filter} onClick={() => { void overview.refetch(); void list.refetch(); }}><RefreshCw className={clsx('w-4 h-4', isFetching && 'animate-spin')} />Atualizar</button>
        <button className="btn-secondary flex items-center gap-1.5" disabled={!filter || rows.length === 0 || file.isPending} onClick={() => file.mutate()}><Download className="w-4 h-4" />Baixar planilha</button>
      </SalesFilterBar>
      {error && <div className="card p-5"><Failure>{errorText(error, 'Não foi possível carregar os pagamentos.')}</Failure></div>}
      {filter && overview.data && made > 0 && (
        <div className={clsx('space-y-4 transition-opacity', overview.isPlaceholderData && 'opacity-60')}><PaymentsOverview data={overview.data} sales={sales} state={state} onState={setState} /></div>
      )}
      {filter && list.data && overview.data && <div className="card overflow-hidden">
        <div className="p-4 flex flex-wrap items-center gap-3 border-b border-line">
          <div className="mr-auto">
            <h2 className="text-sm font-semibold text-ink">{state ? `Cobranças: ${STATE_LABELS[state]}` : 'Cobranças'}</h2>
            <p className="text-xs text-ink-3 flex items-center gap-1.5" role="status">
              <span className={clsx('w-2 h-2 rounded-full', waiting > 0 && 'animate-pulse')} style={{ background: waiting > 0 ? 'var(--warn)' : 'var(--good)' }} aria-hidden />
              {waiting === 0 ? 'Atualiza sozinho. Nenhum pagamento aguardando.' : waiting === 1 ? 'Atualiza sozinho. 1 pagamento aguardando.' : `Atualiza sozinho. ${waiting} pagamentos aguardando.`}
            </p>
          </div>
          {state && <button className="btn-secondary flex items-center gap-1.5" onClick={() => setState('')}><X className="w-4 h-4" />Mostrar todas</button>}
          <div className="relative w-full sm:w-60">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-ink-3" aria-hidden />
            <input id={`${id}-text`} aria-label="Buscar" className="input w-full pl-9" autoComplete="off" placeholder="Número ou código" value={text} onChange={(e) => setText(e.target.value)} />
          </div>
        </div>

        {rows.length === 0 ? (
          <div className="p-8 text-center text-sm text-ink-3 space-y-2">
            <p>Nenhuma cobrança com esses filtros.</p>
            {made === 0 && overview.data.others > 0 && (
              <button className="text-blue-600 dark:text-blue-400 hover:underline" onClick={() => setTest(!test)}>
                {test ? `Ver as vendas com dinheiro de verdade (${overview.data.others})` : `Ver as vendas de teste (${overview.data.others})`}
              </button>
            )}
          </div>
        ) : (
          <>
            <div className="relative overflow-x-auto max-md:hidden">
              <table className="w-full">
                <thead className="bg-surface-2 border-b border-line">
                  <tr><th className={TH}>Criado em</th><th className={TH}>Número</th><th className={TH}>Plano</th><th className={TH}>Roteador</th><th className={TH}>Situação</th><th className={clsx(TH, 'text-right')}>Valor</th><th className={TH}><span className="sr-only">Ações</span></th></tr>
                </thead>
                <tbody className="divide-y divide-line-soft">
                  {rows.map((p) => (
                    <tr key={p.id} className="hover:bg-surface-2 transition-colors">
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
            <ul className="md:hidden divide-y divide-line-soft">
              {rows.map((p) => (
                <li key={p.id} className="p-4 space-y-1.5 text-sm text-ink-2">
                  <div className="flex items-start justify-between gap-3"><span className="font-medium text-ink min-w-0 break-words">{p.plan}</span><span className="tabular-nums font-medium whitespace-nowrap">{money(p.amount_cents)}</span></div>
                  <div className="flex items-center justify-between gap-3"><span className="min-w-0 break-words">{p.place}</span><PaymentBadge payment={p} /></div>
                  <div className="flex items-center justify-between gap-3"><span className="text-xs text-ink-3">{`${formatDateTime(p.created_at)} · ${p.number}`}</span><Open payment={p} onOpen={setOpen} /></div>
                </li>
              ))}
            </ul>
          </>
        )}
        <Pager {...paging} view={viewOf(list.data.totals.matching, list.data.page, paging.size)} total={list.data.totals.matching} label="Páginas da lista de pagamentos" />
      </div>}
      {open && <PaymentDialog payment={open} onClose={() => setOpen(null)} onRecord={() => { setRecord(open); setOpen(null); }} />}
      {record?.device_id && record.registration_id && <RecordDialog deviceId={record.device_id} id={record.registration_id} onClose={() => setRecord(null)} />}
    </div>
  );
}

const Open = ({ payment, onOpen }: { payment: HotspotPayment; onOpen: (p: HotspotPayment) => void }) => (
  <button className="text-blue-600 dark:text-blue-400 hover:underline" aria-label={`Abrir a venda ${payment.number}`} onClick={() => onOpen(payment)}>Abrir</button>
);

const WHATSAPP = { waiting: 'Aguardando envio', sent: 'Enviado', failed: 'Não foi possível enviar' };
const CHARGE_MESSAGE = {
  ...WHATSAPP, off: 'Não enviado: a opção está desligada na Página do visitante',
  unseen: 'Não enviado: o roteador não encontrou o celular no hotspot', limit: 'Não enviado: este número já recebeu muitas mensagens',
};

function PaymentDialog({ payment, onClose, onRecord }: { payment: HotspotPayment; onClose: () => void; onRecord: () => void }) {
  const qc = useQueryClient();
  const { formatDateTime } = useDateTimeFormat();
  const check = useMutation({
    meta: { inlineError: true }, mutationFn: () => paymentsApi.check(payment.id).then((r) => r.data),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: KEY }); },
  });
  const p = check.data ?? payment;
  const net = netOf(p);
  const access = !p.paid_at ? null : p.delivered_at ? p.code : 'Esperando o roteador responder';
  return (
    <Dialog title={`Venda ${p.number}`} onClose={onClose}>
      <div className="flex flex-wrap items-center gap-3"><span className="text-2xl font-bold tabular-nums text-ink">{money(p.amount_cents)}</span><PaymentBadge payment={p} />{p.test && <span className="text-xs text-ink-3">Venda de teste, sem dinheiro de verdade</span>}</div>
      <dl className="grid sm:grid-cols-2 gap-x-6 gap-y-3 text-sm">
        {([
          ['Plano', p.plan], ['Roteador', p.place], ['Criado em', formatDateTime(p.created_at)], ['Pago em', p.paid_at && formatDateTime(p.paid_at)],
          ['Devolvido', p.refunded_cents > 0 && money(p.refunded_cents)], ['Taxa do gateway', p.fee_cents !== null && money(p.fee_cents)], ['Líquido', net !== null && money(net)],
          ['Código de acesso', access], ['Pix por WhatsApp', p.charge_message && CHARGE_MESSAGE[p.charge_message]],
          ['Código por WhatsApp', p.whatsapp && WHATSAPP[p.whatsapp]], ['Aviso do fim por WhatsApp', p.warning && (p.warning === 'waiting' ? 'Sai perto do fim do acesso' : WHATSAPP[p.warning])],
          ['Conta', p.gateway], ['Código no gateway', p.external_id],
        ] as [string, string | null | false][]).filter(([, v]) => v).map(([k, v]) => (
          <div key={k}><dt className="text-xs text-ink-3">{k}</dt><dd className="text-ink break-all">{v}</dd></div>
        ))}
      </dl>
      {p.refunded_cents > 0 && <p className="text-sm text-ink-2">A devolução não corta o acesso. Se precisar, encerre em Usuários online ou exclua o voucher no roteador.</p>}
      {check.isSuccess && <p role="status" className="text-sm text-green-700 dark:text-green-400">Situação conferida agora no gateway.</p>}
      {check.error && <Failure>{errorText(check.error, 'Não foi possível conferir agora.')}</Failure>}
      <div className="flex flex-wrap gap-2">
        {p.external_id && (p.state === 'paid' || p.state === 'pending' || p.state === 'expired') && <button className="btn-secondary flex items-center gap-1.5" disabled={check.isPending} onClick={() => check.mutate()}><RefreshCw className={clsx('w-4 h-4', check.isPending && 'animate-spin')} />Conferir no gateway</button>}
        {p.registration_id && p.device_id ? <button className="btn-secondary" onClick={onRecord}>Ver o cadastro</button>
          : <p className="text-sm text-ink-3 self-center">O cadastro deste visitante já foi apagado.</p>}
      </div>
    </Dialog>
  );
}
