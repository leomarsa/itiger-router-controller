import { useQuery } from '@tanstack/react-query';
import { phoneCodeApi } from '../../services/api';

/**
 * Whether the server can send codes now, asked every half minute. Null until the
 * first answer. `configured` is false where there is no SMS or WhatsApp to send by.
 */
export function useCodeStatus(): { configured: boolean; online: boolean } | null {
  const { data, isError } = useQuery({
    queryKey: ['code-status'], queryFn: () => phoneCodeApi.status().then((r) => r.data), refetchInterval: 30_000, retry: false, gcTime: 0,
  });
  // The panel itself didn't answer: nothing can be sent either.
  if (isError) return { configured: data?.configured ?? true, online: false };
  return data ?? null;
}

/** The light on the public pages (iTiger). */
export default function ServerOnline({ status, isDark }: { status: ReturnType<typeof useCodeStatus>; isDark: boolean }) {
  if (!status?.configured) return null;
  return (
    <p role="status" className={`flex items-start justify-center gap-2 text-xs ${isDark ? 'text-slate-300' : 'text-slate-600'}`}>
      <span className={`w-2.5 h-2.5 rounded-full flex-shrink-0 mt-[3px] ${status.online ? 'bg-green-500' : 'bg-red-500'}`} />
      <span>{status.online ? 'Servidor online' : 'Servidor offline: os códigos por SMS e WhatsApp não funcionam agora.'}</span>
    </p>
  );
}
