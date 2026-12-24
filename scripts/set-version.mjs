#!/usr/bin/env node
// Sets the version of the whole system: node scripts/set-version.mjs 2.5.0
// Describe it at the top of CHANGELOG.md too; a frontend test checks that they agree.
import { readFileSync, writeFileSync } from 'node:fs';

const version = process.argv[2] ?? '';
if (!/^\d+\.\d+\.\d+$/.test(version)) {
  console.error('Usage: node scripts/set-version.mjs <major.minor.patch>');
  process.exit(1);
}
for (const dir of ['frontend', 'backend']) {
  for (const name of ['package.json', 'package-lock.json']) {
    const file = new URL(`../${dir}/${name}`, import.meta.url);
    const json = JSON.parse(readFileSync(file, 'utf8'));
    json.version = version;
    if (json.packages) json.packages[''].version = version;
    writeFileSync(file, JSON.stringify(json, null, 2) + '\n');
  }
}
console.log(version);
