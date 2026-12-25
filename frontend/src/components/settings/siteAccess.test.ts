import { describe, expect, it } from 'vitest';
import { accessPayload, choiceOf, choiceReady, isLimited, NO_SITES, singleRole } from './siteAccess';

const site = (site_id: number, role: string) => ({ site_id, site_name: `S${site_id}`, role });

describe('site access of an account', () => {
  it('gives the account its role in each chosen site and group', () => {
    expect(accessPayload('operator', { all: false, sites: [2, 5], groups: [1] })).toEqual({
      site_roles: [{ site_id: 2, role: 'operator' }, { site_id: 5, role: 'operator' }],
      group_roles: [{ group_id: 1, role: 'operator' }],
    });
  });

  it('never limits an admin, whatever was ticked before', () => {
    expect(accessPayload('admin', { all: false, sites: [2], groups: [1] })).toEqual({ site_roles: [], group_roles: [] });
    expect(choiceReady('admin', NO_SITES)).toBe(true);
  });

  it('is not ready with no site ticked, which would mean every site', () => {
    expect(choiceReady('viewer', NO_SITES)).toBe(false);
    expect(choiceReady('viewer', { ...NO_SITES, all: true })).toBe(true);
    expect(choiceReady('viewer', { ...NO_SITES, sites: [1] })).toBe(true);
  });

  it('reads an account back, and tells when its role differs between sites', () => {
    expect(isLimited({ role: 'viewer', site_roles: [], group_roles: [] })).toBe(false);
    expect(singleRole({ role: 'viewer' })).toBe('viewer');
    const same = { role: 'viewer' as const, site_roles: [site(1, 'operator'), site(2, 'operator')] };
    expect(singleRole(same)).toBe('operator');
    expect(choiceOf(same)).toEqual({ all: false, sites: [1, 2], groups: [] });
    expect(singleRole({ role: 'viewer', site_roles: [site(1, 'operator'), site(2, 'viewer')] })).toBeNull();
  });
});
