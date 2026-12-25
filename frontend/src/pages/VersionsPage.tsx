import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowUpCircle, CheckCircle2, CloudOff, Loader2, RefreshCw } from 'lucide-react';
import portuguese from '../../../CHANGELOG.md?raw';
import english from '../../../CHANGELOG.en.md?raw';
import UpdateCommands from '../components/UpdateCommands';
import { SOURCE_URL, UPSTREAM_URL } from '../brand';
import { EN } from '../i18n/language';
import { systemApi } from '../services/api';
import { boldParts, newReleases, parseChangelog, releaseDate, type Release } from '../utils/changelog';
import { APP_VERSION, UPSTREAM_VERSION } from '../version';

const INSTALLED = parseChangelog(EN ? english : portuguese);

const SECTION_COLORS: Record<string, string> = {
  Novidades: 'var(--info)', Melhorias: 'var(--good)', Correções: 'var(--warn)',
  "What's new": 'var(--info)', Improvements: 'var(--good)', Fixes: 'var(--warn)',
};

function ReleaseCard({ release, tag }: { release: Release; tag?: string }) {
  return (
    <article className="card p-5">
      <header className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h2 className="text-base font-semibold text-ink">v{release.version}</h2>
        {tag && <span className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-surface-3 text-ink-2">{tag}</span>}
        <time dateTime={release.date} className="text-xs text-ink-3 sm:ml-auto">{releaseDate(release.date)}</time>
      </header>
      {release.sections.map((s) => (
        <section key={s.title} className="mt-4">
          <h3 className="flex items-center gap-2 text-xs font-semibold text-ink-2">
            <span className="w-2 h-2 rounded-full" style={{ background: SECTION_COLORS[s.title] ?? 'var(--ink-4)' }} />
            {s.title}
          </h3>
          <ul className="mt-2 space-y-1.5 list-disc pl-6 text-sm text-ink-2">
            {s.items.map((item) => (
              <li key={item}>
                {boldParts(item).map((part, i) => (i % 2 ? <strong key={i} className="font-semibold text-ink">{part}</strong> : part))}
              </li>
            ))}
          </ul>
        </section>
      ))}
    </article>
  );
}

export default function VersionsPage() {
  const qc = useQueryClient();
  const [checking, setChecking] = useState(false);
  const { data: check, isLoading, isError } = useQuery({
    queryKey: ['version-check'],
    queryFn: () => systemApi.versionCheck().then((r) => r.data),
    staleTime: 60 * 60_000,
    refetchOnWindowFocus: false,
  });
  const updateAvailable = !!check?.update_available;
  const { data: published } = useQuery({
    queryKey: ['published-changelog', check?.latest],
    queryFn: () => systemApi.changelog().then((r) => r.data.text),
    enabled: updateAvailable,
    staleTime: 60 * 60_000,
  });
  const upcoming = published ? newReleases(parseChangelog(published), INSTALLED) : [];

  const checkNow = async () => {
    setChecking(true);
    try {
      const { data } = await systemApi.versionCheck(true);
      qc.setQueryData(['version-check'], data);
      await qc.invalidateQueries({ queryKey: ['published-changelog'] });
    } catch {
      qc.setQueryData(['version-check'], { current: APP_VERSION, latest: null, update_available: false });
    } finally {
      setChecking(false);
    }
  };

  let status = { icon: CloudOff, color: 'var(--ink-3)', text: 'Não foi possível consultar o GitHub agora. Tente de novo mais tarde.' };
  if (isLoading) status = { icon: Loader2, color: 'var(--ink-3)', text: 'Procurando versão nova…' };
  else if (check?.disabled) status = { icon: CloudOff, color: 'var(--ink-3)', text: 'A verificação de versão nova está desligada em Configurações, no modo sem internet.' };
  else if (updateAvailable) status = { icon: ArrowUpCircle, color: 'var(--info)', text: `A versão v${check?.latest} está disponível.` };
  else if (check?.latest && !isError) status = { icon: CheckCircle2, color: 'var(--good)', text: 'O sistema está atualizado.' };
  const StatusIcon = status.icon;

  return (
    <div className="max-w-4xl mx-auto space-y-5">
      <div>
        <h1 className="text-xl font-semibold text-ink">Versões e novidades</h1>
        <p className="text-sm text-ink-3 mt-1">As melhorias do sistema, da versão mais nova para a mais antiga.</p>
      </div>

      <div className="card p-5">
        <div className="flex flex-wrap items-center gap-4">
          <div>
            <div className="text-xs text-ink-3">Versão instalada</div>
            <div className="text-2xl font-semibold text-ink">{APP_VERSION}</div>
          </div>
          <div className="flex items-center gap-2 text-sm text-ink-2 flex-1 min-w-[14rem]" role="status">
            <StatusIcon className={`w-5 h-5 flex-shrink-0 ${isLoading ? 'animate-spin' : ''}`} style={{ color: status.color }} />
            {status.text}
          </div>
          {!check?.disabled && (
            <button type="button" onClick={checkNow} disabled={checking || isLoading} className="btn-secondary inline-flex items-center gap-1.5">
              <RefreshCw className={`w-4 h-4 ${checking ? 'animate-spin' : ''}`} /> Verificar agora
            </button>
          )}
        </div>
        {updateAvailable && (
          <div className="mt-4 pt-4 border-t text-sm text-ink-2" style={{ borderColor: 'var(--line)' }}>
            Para atualizar, rode este comando no servidor. Os dados e as senhas são mantidos.
            <UpdateCommands className="mt-2 p-3 rounded-lg bg-surface-2 text-ink" />
          </div>
        )}
      </div>

      {upcoming.map((r) => <ReleaseCard key={r.version} release={r} tag="Disponível" />)}
      {INSTALLED.map((r, i) => <ReleaseCard key={r.version} release={r} tag={i === 0 ? 'Instalada' : undefined} />)}

      <p className="text-xs text-ink-3">
        A linha 2.x parte do{' '}
        <a className="underline" href={UPSTREAM_URL} target="_blank" rel="noreferrer">mikrotik-manager</a> {UPSTREAM_VERSION}.
        As melhorias anteriores estão nas{' '}
        <a className="underline" href={`${SOURCE_URL}/blob/main/docs/release-notes.md`} target="_blank" rel="noreferrer">notas do projeto original</a>, em inglês.
      </p>
    </div>
  );
}
