import { describe, expect, it } from 'vitest';
import type { Site, SiteGroup } from '../../store/siteStore';
import { followed, reachOf } from './recipientSites';

const sites = [{ id: 1, name: 'Centro' }, { id: 2, name: 'Norte' }, { id: 3, name: 'Sul' }] as Site[];
const groups = [{ id: 9, name: 'Cliente', site_ids: [2, 3] }] as SiteGroup[];
const site = (site_id: number) => ({ site_id, site_name: '', role: 'viewer' });

describe('reachOf', () => {
  it('is every site for an account with no limit, and for nobody', () => {
    expect(reachOf({ id: 1, username: 'a', site_roles: [], group_roles: [] }, groups)).toBeNull();
    expect(reachOf(undefined, groups)).toBeNull();
  });
  it('joins the sites of the account and of its groups', () => {
    expect(reachOf({ id: 1, username: 'a', site_roles: [site(1), site(2)], group_roles: [{ group_id: 9, group_name: '', role: 'viewer' }] }, groups)).toEqual([1, 2, 3]);
  });
});

describe('followed', () => {
  const names = (chosen: number[] | null, reach: number[] | null) => followed(chosen, reach, sites)?.map((s) => s.name) ?? 'all';
  it('is every site only when nothing limits it', () => {
    expect(names(null, null)).toBe('all');
    expect(names([2], null)).toEqual(['Norte']);
    expect(names(null, [1])).toEqual(['Centro']);
    expect(names([1, 2], [2, 3])).toEqual(['Norte']);
  });
  it('is none when the chosen site was deleted', () => {
    expect(names([7], null)).toEqual([]);
    expect(names([], null)).toEqual([]);
  });
});
