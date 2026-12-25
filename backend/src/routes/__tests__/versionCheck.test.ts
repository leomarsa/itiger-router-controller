/**
 * The update check's 24-hour cache answers only for the version and channel
 * that wrote it. After an update it said the newest release was older than
 * the one running (reported in #443).
 */
jest.mock('../../config/database');
jest.mock('../../middleware/auth', () => ({
  requireAuth: (_req: unknown, _res: unknown, next: () => void) => next(),
  requireAdmin: (_req: unknown, _res: unknown, next: () => void) => next(),
  fleetOnly: (_req: unknown, _res: unknown, next: () => void) => next(),
}));

import request from 'supertest';
import express from 'express';
import { query } from '../../config/database';

const mockedQuery = jest.mocked(query);
const SOURCE = 'https://raw.githubusercontent.com/leomarsa/itiger-router-controller/main/frontend/package.json';

let systemRoutes: express.Router;
beforeAll(() => {
  process.env.npm_package_version = '1.0.16';
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  systemRoutes = require('../system').default;
});

function makeApp() {
  const app = express();
  app.use('/api/system', systemRoutes);
  return app;
}

describe('GET /api/system/version-check', () => {
  let cache: Record<string, unknown> | undefined;
  const fetchMock = jest.fn();

  beforeEach(() => {
    cache = undefined;
    fetchMock.mockReset().mockResolvedValue({ ok: true, json: async () => ({ version: '1.0.17' }) });
    global.fetch = fetchMock as unknown as typeof fetch;
    mockedQuery.mockReset().mockImplementation(async (sql: string, params?: unknown[]) => {
      if (sql.includes("'update_check_enabled'")) return [] as never;
      if (sql.includes('SELECT value') && sql.includes("'version_check_cache'")) return (cache ? [{ value: cache }] : []) as never;
      if (sql.includes('INSERT INTO app_settings')) cache = JSON.parse(String(params?.[0]));
      return [] as never;
    });
  });

  const fresh = () => new Date().toISOString();

  it('uses a fresh cache written by this version for this channel', async () => {
    cache = { version: '1.0.17', checked_at: fresh(), for_version: '1.0.16', source: SOURCE };
    const res = await request(makeApp()).get('/api/system/version-check');
    expect(res.body).toEqual({ current: '1.0.16', latest: '1.0.17', update_available: true });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('checks again after an update, rather than call an older release the latest', async () => {
    cache = { version: '1.0.15', checked_at: fresh(), for_version: '1.0.15', source: SOURCE };
    const res = await request(makeApp()).get('/api/system/version-check');
    expect(fetchMock).toHaveBeenCalledWith(SOURCE, expect.anything());
    expect(res.body).toEqual({ current: '1.0.16', latest: '1.0.17', update_available: true });
    expect(cache).toMatchObject({ version: '1.0.17', for_version: '1.0.16', source: SOURCE });
  });

  it('checks again when the cache came from the other channel', async () => {
    cache = { version: '1.1.0-beta.48', checked_at: fresh(), for_version: '1.0.16',
      source: SOURCE.replace('/main/', '/dev/') };
    const res = await request(makeApp()).get('/api/system/version-check');
    expect(fetchMock).toHaveBeenCalled();
    expect(res.body.latest).toBe('1.0.17');
  });

  it('checks again for a cache from before it said what wrote it', async () => {
    cache = { version: '1.0.15', checked_at: fresh() };
    await request(makeApp()).get('/api/system/version-check');
    expect(fetchMock).toHaveBeenCalled();
  });

  it('checks again once the cache is a day old', async () => {
    cache = { version: '1.0.16', checked_at: new Date(Date.now() - 25 * 3600_000).toISOString(),
      for_version: '1.0.16', source: SOURCE };
    await request(makeApp()).get('/api/system/version-check');
    expect(fetchMock).toHaveBeenCalled();
  });

  it('looks again when asked, but not twice within a minute', async () => {
    cache = { version: '1.0.16', checked_at: new Date(Date.now() - 2 * 60_000).toISOString(),
      for_version: '1.0.16', source: SOURCE };
    const res = await request(makeApp()).get('/api/system/version-check?refresh=1');
    expect(res.body.latest).toBe('1.0.17');
    await request(makeApp()).get('/api/system/version-check?refresh=1');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("doesn't call the running version the latest when GitHub answers an error", async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 503 });
    const res = await request(makeApp()).get('/api/system/version-check');
    expect(res.body).toEqual({ current: '1.0.16', latest: null, update_available: false });
    expect(cache).toBeUndefined();
  });
});

describe('GET /api/system/changelog', () => {
  const fetchMock = jest.fn();
  let off = false;

  beforeEach(() => {
    off = false;
    global.fetch = fetchMock.mockReset() as unknown as typeof fetch;
    mockedQuery.mockReset().mockImplementation(async () => (off ? [{ value: false }] : []) as never);
  });

  const get = async () => (await request(makeApp()).get('/api/system/changelog')).body;

  it('answers null when GitHub fails, then the text, then the same text without asking again', async () => {
    fetchMock.mockRejectedValueOnce(new Error('offline'));
    expect(await get()).toEqual({ text: null });
    fetchMock.mockResolvedValue({ ok: true, text: async () => '# Versões' });
    expect(await get()).toEqual({ text: '# Versões' });
    expect(await get()).toEqual({ text: '# Versões' });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock).toHaveBeenLastCalledWith(SOURCE.replace('frontend/package.json', 'CHANGELOG.md'), expect.anything());
  });

  it('gives a panel in English the English one', async () => {
    fetchMock.mockResolvedValue({ ok: true, text: async () => '# Versions' });
    const res = await request(makeApp()).get('/api/system/changelog').set('X-Language', 'en');
    expect(res.body).toEqual({ text: '# Versions' });
    expect(fetchMock).toHaveBeenLastCalledWith(SOURCE.replace('frontend/package.json', 'CHANGELOG.en.md'), expect.anything());
  });

  it("doesn't contact GitHub when the update check is off", async () => {
    off = true;
    expect(await get()).toEqual({ text: null });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
