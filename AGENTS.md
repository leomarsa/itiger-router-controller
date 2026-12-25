# Notes for coding agents

Read [CONTRIBUTING.md](CONTRIBUTING.md) first: it covers the branches, the checks to run before a
pull request, and how changes that write to a device must work.

## Commit messages

- First line: a lower-case prefix (`feat:`, `fix:`, `refactor:`, `docs:`, `chore:`, `test:`),
  then what the commit does, as a command, with no full stop.
- Under 50 characters if you can, 72 at most. Don't squeeze several changes into one title:
  make separate commits.
- Say why in the body, after a blank line, when the title doesn't: what was wrong, and the issue
  or discussion it came from (`#563`, `Discussion #85`). Keep it to a few lines.
- Release commits stay `Release <version>`, e.g. `Release 1.2.0-beta.16`.

Examples:

```
fix: parse "proto" in interface names

A firewall log line from an interface called "a.proto" read the wrong
word as the protocol. Found by the fuzz tests.
```

```
docs: add commit message conventions (#563)
```

## Languages

The panel comes in Portuguese (Brazil) and English, and only those two. Upstream's source stays in
English and our own modules in Portuguese; the build adds the other language from a dictionary:

- Text written in English needs an entry in `frontend/src/i18n/pt-BR.json`. When a word needs another translation in one
  file, or is a short lower-case value the build can't tell from code, the key is `File#text`, such as `PppCard#on`.
- Text written in Portuguese in the frontend needs an entry in `frontend/src/i18n/en.json`.
- Portuguese messages from the backend need an entry in `backend/src/utils/englishMessages.ts`, and English ones in
  `backend/src/utils/portugueseMessages.json`. Only the fields in `portugueseMessages.ts` are translated.

## Versions and changelog

Every change to `main` that a user of the panel can notice gets a version, in the same push:

1. Add it at the top of [CHANGELOG.md](CHANGELOG.md), in Portuguese, for the person using the panel:
   `## 2.5.0 - 2027-01-31`, then `### Novidades`, `### Melhorias` or `### Correções`, then one line
   per item (`- **Name**: what it does`). Use the date in America/Cuiaba. The panel's **Versões**
   page is made from this file. Add the same entry in English to [CHANGELOG.en.md](CHANGELOG.en.md),
   which the panel shows in English.
2. Run `node scripts/set-version.mjs 2.5.0`. New module or feature: raise the middle number. Only
   fixes or small improvements: raise the last one. Never go down: the update notice and restoring
   a platform backup compare versions.
3. Run `npm test` in `frontend/`: it fails if the changelog and the version don't agree.

Changes only to docs, tests or CI need no version. `docs/release-notes.md` is upstream's and stays
as it is. After merging a newer mikrotik-manager, update `UPSTREAM_VERSION` in
`frontend/src/version.ts` and say so in the changelog.
