import clsx from 'clsx';
import type { HotspotUsage, UsageState } from '../../services/api';
import { useDateTimeFormat } from '../../hooks/useDateTimeFormat';
import { span, timeLeft, type Left } from '../../utils/usage';
import { dataLabel } from '../../utils/vouchers';

export const USAGE_LABELS: Record<UsageState, string> = { online: 'Online', active: 'Com saldo', unused: 'Não usado', ended: 'Terminou' };
const COLORS: Record<UsageState, string> = {
  online: 'bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-300',
  active: 'bg-blue-100 text-blue-800 dark:bg-blue-900/40 dark:text-blue-300',
  unused: 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300',
  ended: 'bg-gray-100 text-gray-700 dark:bg-slate-700 dark:text-slate-300',
};
const KINDS: Record<HotspotUsage['kind'], string> = { pix: 'Pix', free: 'Grátis', voucher: 'Voucher' };
const NOTE = 'block text-xs text-gray-500 dark:text-slate-400';

export const UsageBadge = ({ state }: { state: UsageState }) => (
  <span className={clsx('inline-block rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap', COLORS[state])}>{USAGE_LABELS[state]}</span>
);

export const accessName = (u: HotspotUsage): string => (u.plan ? `${u.plan} (${KINDS[u.kind]})` : KINDS[u.kind]);

/** How much time, and data when it has a limit, this access still has. */
export function LeftOf({ usage: u }: { usage: HotspotUsage }) {
  const { formatDateTime } = useDateTimeFormat();
  const left = timeLeft(u);
  const note: Record<Left['how'], string> = {
    clock: u.ends_at ? `Até ${formatDateTime(u.ends_at)}` : '',
    online: u.ends_at ? `Só conta online, para usar até ${formatDateTime(u.ends_at)}` : 'Só conta enquanto está online', unused: 'Conta a partir da primeira conexão',
  };
  return (
    <div className="min-w-[9rem]">
      {u.state === 'ended' ? <>Nada<span className={NOTE}>{u.ends_at ? `Terminou em ${formatDateTime(u.ends_at)}` : 'Já terminou'}</span></>
        : !left ? <>Sem prazo registrado</>
        : (
          <>
            <span className="font-medium text-gray-900 dark:text-white">{u.total_seconds ? `${span(left.seconds)} de ${span(u.total_seconds)}` : span(left.seconds)}</span>
            {left.share !== null && (
              <span aria-hidden className="block h-1.5 my-1 rounded-full bg-gray-200 dark:bg-slate-700 overflow-hidden">
                <span className={clsx('block h-full rounded-full', left.share < 0.1 ? 'bg-amber-500' : 'bg-blue-500')} style={{ width: `${left.share * 100}%` }} />
              </span>
            )}
            <span className={NOTE}>{note[left.how]}</span>
          </>
        )}
      {u.total_bytes !== null && u.left_bytes !== null && <span className={NOTE}>{`Dados: ${dataLabel(u.left_bytes)} de ${dataLabel(u.total_bytes)}`}</span>}
    </div>
  );
}

export const DataOf = ({ down, up }: { down: number | null; up: number | null }) => (down === null || up === null ? <>Não guardado</>
  : <>{`Baixou ${dataLabel(down)}`}<span className={NOTE}>{`Enviou ${dataLabel(up)}`}</span></>);

export const OnlineTime = ({ usage: u }: { usage: HotspotUsage }) => (
  <>{span(u.online_seconds)}<span className={NOTE}>{u.connections === 1 ? '1 conexão' : `${u.connections} conexões`}</span></>
);
