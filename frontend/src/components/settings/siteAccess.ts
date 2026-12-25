import type { UserRole } from '../../types';

export interface UserSiteRole { site_id: number; site_name: string; role: string }
/** Access to every site in a group (#306). */
export interface UserGroupRole { group_id: number; group_name: string; role: string }

/** Which sites an account reaches: all of them, or the ones ticked. */
export interface SiteChoice { all: boolean; sites: number[]; groups: number[] }

/** A new account starts with nothing ticked, so that opening every site is a choice and not an oversight. */
export const NO_SITES: SiteChoice = { all: false, sites: [], groups: [] };

interface Limits { role: UserRole; site_roles?: UserSiteRole[]; group_roles?: UserGroupRole[] }

export const isLimited = (u: Limits): boolean => (u.site_roles?.length ?? 0) + (u.group_roles?.length ?? 0) > 0;

/** The one role an account has everywhere it reaches, or null when it differs between sites. */
export function singleRole(u: Limits): UserRole | null {
  if (!isLimited(u)) return u.role;
  const roles = new Set([...(u.site_roles ?? []), ...(u.group_roles ?? [])].map((r) => r.role));
  return roles.size === 1 ? [...roles][0] as UserRole : null;
}

export function choiceOf(u: Limits): SiteChoice {
  return {
    all: !isLimited(u),
    sites: (u.site_roles ?? []).map((r) => r.site_id),
    groups: (u.group_roles ?? []).map((r) => r.group_id),
  };
}

/** False while "chosen sites" has none: saved like that, the account would reach every site. */
export const choiceReady = (role: UserRole, c: SiteChoice): boolean =>
  role === 'admin' || c.all || c.sites.length + c.groups.length > 0;

/** What the server stores for a role and a choice: the same role in each site and group. Admins reach every site. */
export function accessPayload(role: UserRole, c: SiteChoice) {
  const all = role === 'admin' || c.all;
  return {
    site_roles: all ? [] : c.sites.map((site_id) => ({ site_id, role })),
    group_roles: all ? [] : c.groups.map((group_id) => ({ group_id, role })),
  };
}
