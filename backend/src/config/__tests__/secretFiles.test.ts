import { mkdtempSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { loadSecretFiles } from '../secretFiles';

const dir = mkdtempSync(join(tmpdir(), 'mtm-secret-files-'));
const file = (name: string, text: string) => { const f = join(dir, name); writeFileSync(f, text); return f; };

it('reads a secret from its file, without the last line break', () => {
  const env: NodeJS.ProcessEnv = { DB_PASSWORD: '', DB_PASSWORD_FILE: file('a', 'p@ss $1 \n') };
  loadSecretFiles(env);
  expect(env.DB_PASSWORD).toBe('p@ss $1 ');
});

it('leaves a value set directly, and one whose file is empty', () => {
  const env: NodeJS.ProcessEnv = { REDIS_PASSWORD: 'direct', REDIS_PASSWORD_FILE: file('b', 'other'), JWT_SECRET_FILE: file('c', '') };
  loadSecretFiles(env);
  expect([env.REDIS_PASSWORD, env.JWT_SECRET]).toEqual(['direct', undefined]);
});

it('stops when the file cannot be read', () => {
  expect(() => loadSecretFiles({ ENCRYPTION_KEY_FILE: join(dir, 'missing') })).toThrow(/ENOENT/);
});
