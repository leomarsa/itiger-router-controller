import { useId, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { guestPortalApi, type PortalSettings } from '../../services/api';
import { useDateTimeFormat } from '../../hooks/useDateTimeFormat';
import { useIsFleetAdmin } from '../../hooks/useCanWrite';
import { errorText, Failure, Section } from './parts';

/** The public name of the guests' page: one for the whole system. */
export default function PortalDomain() {
  const { data } = useQuery({ queryKey: ['guest-portal-settings'], queryFn: () => guestPortalApi.settings().then((r) => r.data), refetchInterval: 60_000 });
  return data ? <DomainForm key={`${data.host} ${data.auto_certificate}`} saved={data} /> : null;
}

function DomainForm({ saved }: { saved: PortalSettings }) {
  const id = useId();
  const qc = useQueryClient();
  const isAdmin = useIsFleetAdmin();
  const { formatDateTime } = useDateTimeFormat();
  const [host, setHost] = useState(saved.host);
  const [auto, setAuto] = useState(saved.auto_certificate);
  const save = useMutation({
    meta: { inlineError: true },
    mutationFn: () => guestPortalApi.saveSettings({ host, auto_certificate: auto }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['guest-portal-settings'] });
      qc.invalidateQueries({ queryKey: ['guest-portal'] });
    },
  });
  const [result, at] = (saved.certificate ?? '').split(' ');

  return (
    <Section title="Endereço na internet" note="Um só domínio para as páginas de todos os roteadores. O painel de administração não abre por ele.">
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        <fieldset disabled={!isAdmin} className="space-y-3 min-w-0">
          <div>
            <label className="label" htmlFor={`${id}-host`}>Domínio</label>
            <input id={`${id}-host`} className="input w-full" placeholder="wifi.empresa.com.br" autoCapitalize="none" spellCheck={false}
              value={host} onChange={(e) => setHost(e.target.value)} />
          </div>
          <label className="flex items-start gap-2 text-sm text-gray-700 dark:text-slate-300">
            <input type="checkbox" className="rounded mt-0.5" checked={auto} onChange={(e) => setAuto(e.target.checked)} />
            <span>{"Pedir e renovar o certificado sozinho, no Let's Encrypt"}</span>
          </label>
        </fieldset>
        <p className="text-xs text-gray-500 dark:text-slate-400">
          No roteador da internet, encaminhe a porta 80 para a 18080 e a 443 para a 18443 deste servidor. Nunca encaminhe a porta do painel.
        </p>
        {saved.auto_certificate && (
          <p className="text-xs text-gray-600 dark:text-slate-300">
            {result === 'ok' ? `Certificado válido, conferido em ${formatDateTime(at)}.`
              : result === 'failed' ? `O pedido de ${formatDateTime(at)} falhou. Confira o DNS e a porta 80. O sistema tenta de novo.`
              : 'Aguardando o primeiro certificado. Pode levar alguns minutos.'}
          </p>
        )}
        {save.error && <Failure>{errorText(save.error, 'Não foi possível salvar.')}</Failure>}
        {isAdmin
          ? <button className="btn-secondary" disabled={save.isPending || (host === saved.host && auto === saved.auto_certificate)}>{save.isPending ? 'Salvando…' : 'Salvar domínio'}</button>
          : <p className="text-xs text-gray-500 dark:text-slate-400">Só um administrador do sistema muda o domínio.</p>}
      </form>
    </Section>
  );
}
