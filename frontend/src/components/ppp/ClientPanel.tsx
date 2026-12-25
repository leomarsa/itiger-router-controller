import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { useQuery } from '@tanstack/react-query';
import { Star, X } from 'lucide-react';
import { metricsApi, pppApi, type PppClient } from '../../services/api';
import { useDateTimeFormat } from '../../hooks/useDateTimeFormat';
import { bitRate, lasted, routerTime, serviceName, since, stateOf, volume } from '../../utils/ppp';
import { TrafficChart } from './PppCharts';
import StateBadge from './StateBadge';

/** One client, beside the list: who it is, its traffic and its past connections. */
export default function ClientPanel({ deviceId, client, canWatch, onWatch, onClose }: {
  deviceId: number; client: PppClient; canWatch: boolean; onWatch: () => void; onClose: () => void;
}) {
  const { formatDateTime } = useDateTimeFormat();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const traffic = useQuery({
    queryKey: ['ppp-client-traffic', deviceId, client.interface],
    queryFn: () => metricsApi.interfaceTraffic(deviceId, client.interface!, '6h').then((r) => r.data),
    enabled: !!client.interface,
    refetchInterval: 60_000,
  });
  const past = useQuery({
    queryKey: ['ppp-sessions', deviceId, client.name],
    queryFn: () => pppApi.sessions(deviceId, client.name).then((r) => r.data),
    refetchInterval: 60_000,
  });

  const state = stateOf(client);
  const facts: [string, string | null][] = state === 'online' ? [
    ['Conectado há', client.started_at && since(client.started_at)],
    ['Desde', client.started_at && formatDateTime(client.started_at)],
    ['Endereço IP', client.address],
    ['Origem', client.caller_id],
    ['Download agora', client.download_bps === null ? null : bitRate(client.download_bps)],
    ['Upload agora', client.upload_bps === null ? null : bitRate(client.upload_bps)],
    ['Baixado na sessão', client.interface ? volume(client.download_bytes ?? 0) : null],
    ['Enviado na sessão', client.interface ? volume(client.upload_bytes ?? 0) : null],
  ] : [
    ['Desconectado desde', client.offline_since ? formatDateTime(client.offline_since) : routerTime(client.last_logged_out)],
    ['Motivo informado', client.last_disconnect_reason],
    ['Última origem', client.last_caller_id],
  ];

  return createPortal(
    <div className="fixed inset-0 z-40 flex justify-end" role="dialog" aria-modal="true" aria-label={`Cliente ${client.name}`}>
      <button className="absolute inset-0 bg-black/40 cursor-default" aria-label="Fechar" onClick={onClose} />
      <aside className="relative w-full max-w-lg h-full overflow-y-auto p-5 space-y-5 shadow-xl" style={{ background: 'var(--surface)' }}>
        <header className="flex items-start gap-3">
          <div className="min-w-0 flex-1">
            <h2 className="text-lg font-semibold text-ink break-words">{client.name}</h2>
            {client.comment && <p className="text-sm text-ink-2 break-words">{client.comment}</p>}
            <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-ink-3">
              <StateBadge state={state} />
              <span>{serviceName(client.service ?? client.user_service)}</span>
              {client.profile && <span>Perfil {client.profile}</span>}
              {!client.registered && <span>Sem cadastro no roteador</span>}
            </div>
          </div>
          <button onClick={onClose} aria-label="Fechar" className="p-1.5 rounded-lg text-ink-3 hover:bg-surface-3"><X className="w-5 h-5" /></button>
        </header>

        <div className="card-subtle p-3 flex items-center gap-3">
          <p className="text-xs text-ink-2 flex-1">
            {client.watched ? 'Você será avisado quando este cliente cair e quando ele voltar.' : 'Receba um aviso quando este cliente cair e quando ele voltar.'}
          </p>
          <button onClick={onWatch} disabled={!canWatch} className="btn-secondary text-xs py-1.5 px-3 inline-flex items-center gap-1.5 disabled:opacity-50">
            <Star className="w-3.5 h-3.5" fill={client.watched ? 'currentColor' : 'none'} /> {client.watched ? 'Parar de avisar' : 'Avisar quedas'}
          </button>
        </div>

        <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
          {facts.map(([k, v]) => (
            <div key={k}><dt className="text-xs text-ink-3">{k}</dt><dd className="text-ink break-words">{v || 'Sem informação'}</dd></div>
          ))}
        </dl>

        {state === 'online' && (
          <section>
            <h3 className="text-sm font-semibold text-ink mb-2">Tráfego nas últimas 6 horas</h3>
            {!client.interface
              ? <p className="text-xs text-ink-3">O roteador não separa o tráfego desta sessão, porque o mesmo usuário está conectado mais de uma vez ou a interface dele não foi identificada.</p>
              : traffic.isError ? <p className="text-xs text-ink-3">Não foi possível ler o histórico de tráfego agora.</p>
                : <div className="h-48">{traffic.data && <TrafficChart points={traffic.data.map((p) => ({ time: p.time, download: p.tx * 8, upload: p.rx * 8 }))} />}</div>}
          </section>
        )}

        <section>
          <h3 className="text-sm font-semibold text-ink mb-2">Conexões anteriores</h3>
          {past.isError ? <p className="text-xs text-ink-3">Não foi possível ler as conexões anteriores.</p>
            : !past.data ? <p className="text-xs text-ink-3">Lendo…</p>
              : past.data.length === 0 ? <p className="text-xs text-ink-3">Nenhuma ainda. O histórico começa quando o painel passa a ler o concentrador.</p> : (
                <ul className="divide-y" style={{ borderColor: 'var(--line-soft)' }}>
                  {past.data.map((s) => (
                    <li key={s.id} className="py-2 text-xs text-ink-2" style={{ borderColor: 'var(--line-soft)' }}>
                      <div className="flex justify-between gap-3">
                        <span className="text-ink">{formatDateTime(s.started_at)}</span>
                        <span>durou {lasted(new Date(s.ended_at).getTime() - new Date(s.started_at).getTime())}</span>
                      </div>
                      <div className="flex justify-between gap-3 text-ink-3">
                        <span className="font-mono">{s.address && s.caller_id ? `${s.address} de ${s.caller_id}` : s.address ?? s.caller_id}</span>
                        <span>{`${volume(s.download_bytes)} baixados, ${volume(s.upload_bytes)} enviados`}</span>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
        </section>
      </aside>
    </div>,
    document.body,
  );
}
