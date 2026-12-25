import type { User } from '../../types';
import type { Site, SiteGroup } from '../../store/siteStore';
import type { UserGroupRole, UserSiteRole } from './siteAccess';

/** An account as the users list gives it. */
export type Account = Pick<User, 'id' | 'username' | 'whatsapp'> & { site_roles?: UserSiteRole[]; group_roles?: UserGroupRole[] };

/** The sites an account may see, directly or through a group; null when it reaches every site. */
export function reachOf(account: Account | undefined, groups: SiteGroup[]): number[] | null {
  const sites = account?.site_roles ?? [];
  const inGroups = account?.group_roles ?? [];
  if (sites.length + inGroups.length === 0) return null;
  const viaGroup = inGroups.flatMap((r) => groups.find((g) => g.id === r.group_id)?.site_ids ?? []);
  return [...new Set([...sites.map((r) => r.site_id), ...viaGroup])];
}

/** The sites whose alerts someone really gets: the chosen ones, within those the account may see. Null is every site. */
export function followed(chosen: number[] | null, reach: number[] | null, sites: Site[]): Site[] | null {
  if (chosen === null && reach === null) return null;
  return sites.filter((s) => [chosen, reach].every((list) => list === null || list.includes(s.id)));
}
