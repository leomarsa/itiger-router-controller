/**
 * Passwords and keys given as files: DB_PASSWORD_FILE names a file holding what
 * DB_PASSWORD would. install.sh keeps them encrypted on disk and opens them
 * only in memory (docs/secrets.md); given as files they stay out of the
 * container's settings, which Docker writes to disk and shows in `docker inspect`.
 *
 * Imported first by index.ts: other modules read these when they load.
 */
import { readFileSync } from 'fs';

const NAMES = ['DB_PASSWORD', 'REDIS_PASSWORD', 'INFLUXDB_TOKEN', 'JWT_SECRET', 'ENCRYPTION_KEY', 'ENCRYPTION_KEY_PREVIOUS'];

export function loadSecretFiles(env: NodeJS.ProcessEnv = process.env): void {
  for (const name of NAMES) {
    const file = env[`${name}_FILE`];
    if (!file || env[name]) continue;
    // An unreadable file must stop the start: carrying on without
    // ENCRYPTION_KEY, say, would generate another.
    const value = readFileSync(file, 'utf8').replace(/\r?\n$/, '');
    if (value) env[name] = value;
  }
}

loadSecretFiles();
