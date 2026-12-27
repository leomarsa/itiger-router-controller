import type { ReactNode } from 'react';
import { Activity, Clock, Cpu, MemoryStick, type LucideIcon } from 'lucide-react';
import clsx from 'clsx';
import { useDateTimeFormat } from '../../hooks/useDateTimeFormat';
import { lasted } from '../../utils/ppp';

const megabytes = (bytes: number) => `${Math.round(bytes / 1024 / 1024)} MB`;

export function ResourceCard({ icon: Icon, label, className, children }: { icon: LucideIcon; label: string; className?: string; children: ReactNode }) {
  return (
    <div className={clsx('card p-4 min-w-0', className)}>
      <div className="flex items-center gap-2 mb-2">
        <Icon className="w-4 h-4 text-blue-500 flex-shrink-0" />
        <span className="text-xs font-medium text-gray-500 dark:text-slate-400 truncate">{label}</span>
      </div>
      {children}
    </div>
  );
}

/** A device's CPU, memory, uptime and version, as its page and the PPP concentrator page show them. Null is not read. */
export default function ResourceCards({ cpu, memUsed, memTotal, uptimeSeconds, bootAt, version, firmware, versionClass, noVersion, children }: {
  cpu: number | null; memUsed: number | null; memTotal: number | null; uptimeSeconds: number | null; bootAt?: string | null;
  version?: string | null; firmware?: string | null; versionClass?: string;
  /** Leaves the version card out. */
  noVersion?: boolean;
  /** More cards, shown before the version. */
  children?: ReactNode;
}) {
  const { formatDateTime } = useDateTimeFormat();
  const memory = memUsed !== null && memTotal ? Math.round((memUsed / memTotal) * 100) : null;
  return (
    <>
      <ResourceCard icon={Cpu} label="CPU Load">
        <div className="text-2xl font-bold text-gray-900 dark:text-white">{cpu === null ? '—' : `${Math.round(cpu)}%`}</div>
        {cpu !== null && (
          <div className="mt-2 h-1.5 bg-gray-200 dark:bg-slate-600 rounded-full">
            <div className={clsx('h-full rounded-full transition-all', cpu > 80 ? 'bg-red-500' : cpu > 50 ? 'bg-yellow-500' : 'bg-green-500')}
              style={{ width: `${Math.min(100, Math.max(0, cpu))}%` }} />
          </div>
        )}
      </ResourceCard>

      <ResourceCard icon={MemoryStick} label="Memory">
        <div className="text-2xl font-bold text-gray-900 dark:text-white">{memory === null ? '—' : `${memory}%`}</div>
        {memory !== null && <div className="text-xs text-gray-400 dark:text-slate-500 mt-1">{megabytes(memUsed!)} / {megabytes(memTotal!)}</div>}
      </ResourceCard>

      <ResourceCard icon={Clock} label="Uptime">
        <div className="text-xl font-bold text-gray-900 dark:text-white truncate">{uptimeSeconds === null ? '—' : lasted(uptimeSeconds * 1000)}</div>
        {/* Time since it last booted, not availability (#326). */}
        {bootAt && (
          <div className="text-xs text-gray-500 dark:text-slate-400 mt-0.5" title="Worked out from the device's uptime counter">
            since {formatDateTime(bootAt)}
          </div>
        )}
      </ResourceCard>

      {children}

      {!noVersion && (
        <ResourceCard icon={Activity} label="Version" className={versionClass}>
          <div className="text-sm font-bold text-gray-900 dark:text-white">{version || '—'}</div>
          <div className="text-xs text-gray-400 dark:text-slate-500 mt-1">{firmware || ''}</div>
        </ResourceCard>
      )}
    </>
  );
}
