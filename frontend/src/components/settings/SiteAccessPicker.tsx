import { useQuery } from '@tanstack/react-query';
import { sitesApi, siteGroupsApi } from '../../services/api';
import type { UserRole } from '../../types';
import { choiceReady, type SiteChoice } from './siteAccess';

/** The sites an account being added or edited reaches, under the one role chosen for it. */
export default function SiteAccessPicker({ role, value, onChange }: {
  role: UserRole; value: SiteChoice; onChange: (c: SiteChoice) => void;
}) {
  const { data: sites = [] } = useQuery({ queryKey: ['sites'], queryFn: () => sitesApi.list().then((r) => r.data) });
  const { data: groups = [] } = useQuery({ queryKey: ['site-groups'], queryFn: () => siteGroupsApi.list().then((r) => r.data) });

  if (role === 'admin') {
    return (
      <div>
        <p className="label">Sites com acesso</p>
        <p className="text-sm text-gray-500 dark:text-slate-400">O administrador tem acesso a todos os sites.</p>
      </div>
    );
  }

  const toggle = (list: number[], id: number) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
  const row = 'flex items-center gap-2 px-3 py-1.5 text-sm cursor-pointer text-gray-900 dark:text-white hover:bg-gray-50 dark:hover:bg-slate-700/30';
  return (
    <fieldset className="min-w-0">
      <legend className="label">Sites com acesso</legend>
      <div className="flex flex-wrap gap-x-5 gap-y-1 text-sm text-gray-900 dark:text-white">
        <label className="flex items-center gap-2 cursor-pointer">
          <input type="radio" checked={!value.all} onChange={() => onChange({ ...value, all: false })} /> Só os sites marcados
        </label>
        <label className="flex items-center gap-2 cursor-pointer">
          <input type="radio" checked={value.all} onChange={() => onChange({ ...value, all: true })} /> Todos os sites, inclusive os novos
        </label>
      </div>
      {!value.all && (
        <>
          <div className="mt-2 max-h-52 overflow-y-auto rounded-lg border border-gray-200 dark:border-slate-700 divide-y divide-gray-100 dark:divide-slate-700/50">
            {groups.map((g) => (
              <label key={`g${g.id}`} className={row}>
                <input type="checkbox" checked={value.groups.includes(g.id)} onChange={() => onChange({ ...value, groups: toggle(value.groups, g.id) })} />
                <span className="min-w-0 truncate">{g.name}</span>
                <span className="ml-auto text-xs text-gray-400 whitespace-nowrap">Grupo inteiro</span>
              </label>
            ))}
            {sites.map((s) => {
              const viaGroup = s.group_id != null && value.groups.includes(s.group_id);
              return (
                <label key={s.id} className={row}>
                  <input type="checkbox" disabled={viaGroup} checked={viaGroup || value.sites.includes(s.id)}
                    onChange={() => onChange({ ...value, sites: toggle(value.sites, s.id) })} />
                  <span className="min-w-0 truncate">{s.name}</span>
                </label>
              );
            })}
          </div>
          {!choiceReady(role, value) && <p className="text-xs text-amber-600 mt-1">Marque pelo menos um site.</p>}
        </>
      )}
    </fieldset>
  );
}
