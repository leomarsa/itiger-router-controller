import { LOCALE } from '../i18n/language';
/** Reads CHANGELOG.md, or CHANGELOG.en.md, the record of what each version brought. */
export interface ReleaseSection { title: string; items: string[] }
export interface Release { version: string; /** YYYY-MM-DD */ date: string; sections: ReleaseSection[] }

/** Lines it doesn't know are skipped: the file may come from a newer version than this one. */
export function parseChangelog(text: string): Release[] {
  const releases: Release[] = [];
  for (const line of text.split(/\r?\n/)) {
    if (line.startsWith('## ')) {
      const m = /^## (\d+\.\d+\.\d+) - (\d{4}-\d{2}-\d{2})\s*$/.exec(line);
      if (!m) break;
      releases.push({ version: m[1], date: m[2], sections: [] });
      continue;
    }
    const release = releases[releases.length - 1];
    if (!release) continue;
    if (line.startsWith('### ')) release.sections.push({ title: line.slice(4).trim(), items: [] });
    else if (line.startsWith('- ')) release.sections[release.sections.length - 1]?.items.push(line.slice(2).trim());
  }
  return releases;
}

/** Releases in the published list that the installed one doesn't have. */
export function newReleases(published: Release[], installed: Release[]): Release[] {
  const known = new Set(installed.map((r) => r.version));
  return published.filter((r) => !known.has(r.version));
}

/** "24 de dezembro de 2026". In UTC, or the day would change west of Greenwich. */
export function releaseDate(date: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return date;
  return new Intl.DateTimeFormat(LOCALE, { dateStyle: 'long', timeZone: 'UTC' }).format(d);
}

/** Splits an item at its **bold** parts: odd positions are bold. */
export function boldParts(item: string): string[] {
  return item.split(/\*\*(.+?)\*\*/);
}
