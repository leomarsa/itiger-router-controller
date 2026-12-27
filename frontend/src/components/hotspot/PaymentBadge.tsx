import clsx from 'clsx';
import type { HotspotPayment, PaymentState } from '../../services/api';

export const STATE_LABELS: Record<PaymentState, string> = {
  pending: 'Aguardando', paid: 'Pago', refunded: 'Devolvido', expired: 'Venceu', failed: 'Não gerado',
};
const COLORS: Record<PaymentState, string> = {
  pending: 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300',
  paid: 'bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-300',
  refunded: 'bg-blue-100 text-blue-800 dark:bg-blue-900/40 dark:text-blue-300',
  expired: 'bg-gray-100 text-gray-700 dark:bg-slate-700 dark:text-slate-300',
  failed: 'bg-gray-100 text-gray-700 dark:bg-slate-700 dark:text-slate-300',
};

export const PaymentBadge = ({ payment: p }: { payment: Pick<HotspotPayment, 'state' | 'refunded_cents'> }) => (
  <span className={clsx('inline-block rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap', COLORS[p.state])}>
    {p.state === 'paid' && p.refunded_cents > 0 ? 'Devolvido em parte' : STATE_LABELS[p.state]}
  </span>
);
