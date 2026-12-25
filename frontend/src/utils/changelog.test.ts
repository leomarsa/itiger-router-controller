import { describe, expect, it } from 'vitest';
import changelog from '../../../CHANGELOG.md?raw';
import english from '../../../CHANGELOG.en.md?raw';
import { boldParts, newReleases, parseChangelog, releaseDate } from './changelog';

const releases = parseChangelog(changelog);

// A glob, because the image build type-checks this file without the backend folder.
interface Manifest { version: string; packages?: Record<string, { version?: string }> }
const manifests = import.meta.glob<Manifest>(
  ['../../package.json', '../../package-lock.json', '../../../backend/package.json', '../../../backend/package-lock.json'],
  { eager: true, import: 'default' });

describe('CHANGELOG.md', () => {
  it('starts with the version being built (node scripts/set-version.mjs)', () => {
    expect(Object.keys(manifests)).toHaveLength(4);
    for (const [file, m] of Object.entries(manifests)) {
      expect(m.version, file).toBe(releases[0].version);
      if (m.packages) expect(m.packages[''].version, file).toBe(releases[0].version);
    }
  });

  it('has every heading in the form the panel reads', () => {
    expect(releases).toHaveLength(changelog.match(/^## /gm)!.length);
    for (const r of releases) {
      expect(r.sections.length, r.version).toBeGreaterThan(0);
      for (const s of r.sections) {
        expect(['Novidades', 'Melhorias', 'Correções']).toContain(s.title);
        expect(s.items.length, `${r.version} ${s.title}`).toBeGreaterThan(0);
      }
    }
  });

  it('goes from newest to oldest, without repeating a version', () => {
    const order = (v: string) => v.split('.').reduce((n, p) => n * 1000 + Number(p), 0);
    for (let i = 1; i < releases.length; i++) {
      expect(order(releases[i - 1].version)).toBeGreaterThan(order(releases[i].version));
      expect(releases[i - 1].date >= releases[i].date).toBe(true);
    }
  });
});

describe('CHANGELOG.en.md', () => {
  it('says the same as CHANGELOG.md, item by item', () => {
    const names = new Map([['Novidades', "What's new"], ['Melhorias', 'Improvements'], ['Correções', 'Fixes']]);
    const shape = (list: typeof releases) => list.map((r) => [r.version, r.date, r.sections.map((s) => [names.get(s.title) ?? s.title, s.items.length])]);
    expect(shape(parseChangelog(english))).toEqual(shape(releases));
  });
});

describe('reading a changelog', () => {
  it('returns nothing for text that is not one', () => {
    expect(parseChangelog('<html>404</html>')).toEqual([]);
    expect(parseChangelog('- item\n### Novidades\n')).toEqual([]);
  });

  it('finds the releases that are not installed yet', () => {
    const published = parseChangelog('## 2.6.0 - 2027-01-02\n### Novidades\n- B\n## 2.5.0 - 2027-01-01\n### Novidades\n- A\n');
    expect(newReleases(published, published.slice(1)).map((r) => r.version)).toEqual(['2.6.0']);
    expect(newReleases(published, published)).toEqual([]);
  });

  it('writes the date without shifting the day', () => {
    expect(releaseDate('2026-12-24')).toBe('24 de dezembro de 2026');
  });

  it('separates bold text', () => {
    expect(boldParts('**Mapa**: ao vivo')).toEqual(['', 'Mapa', ': ao vivo']);
  });
});
