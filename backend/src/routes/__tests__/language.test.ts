let signedIn = true;
jest.mock('../../middleware/auth', () => ({
  requireAuth: (req: { user?: unknown }, res: { status: (n: number) => { json: (b: unknown) => void } }, next: () => void) => {
    if (!signedIn) { res.status(401).json({ error: 'no' }); return; }
    req.user = { userId: 7 };
    next();
  },
}));
let mine: string | null = null;
let company: unknown;
jest.mock('../../config/database', () => ({
  queryOne: jest.fn(async (sql: string, params: unknown[]) => {
    if (sql.includes('app_settings')) return company === undefined ? null : { value: company };
    if (sql.startsWith('UPDATE')) { expect(params[1]).toBe(7); mine = params[0] as string; }
    return { language: mine };
  }),
}));

import express from 'express';
import request from 'supertest';
import router from '../language';
import { errorLanguage, fieldLanguage } from '../../utils/language';

const app = express().use(express.json()).use('/api/auth/language', router);

beforeEach(() => { signedIn = true; mine = null; company = undefined; });

describe('/api/auth/language', () => {
  it('follows the company until the account chooses, and is Portuguese on an install without the setting', async () => {
    expect((await request(app).get('/api/auth/language')).body).toEqual({ language: null, company_language: 'pt-BR' });
    company = 'en';
    expect((await request(app).get('/api/auth/language')).body).toEqual({ language: null, company_language: 'en' });
    expect((await request(app).put('/api/auth/language').send({ language: 'pt-BR' })).body).toEqual({ language: 'pt-BR', company_language: 'en' });
  });
  it('refuses other languages and anyone not signed in', async () => {
    for (const language of ['fr', null, 1, undefined]) expect((await request(app).put('/api/auth/language').send({ language })).status).toBe(400);
    expect(mine).toBeNull();
    signedIn = false;
    expect((await request(app).get('/api/auth/language')).status).toBe(401);
  });
});

describe('answers in the language of the panel', () => {
  const at = new Date('2026-12-24T20:00:00Z');
  const server = express().use(errorLanguage)
    .get('/error', (_req, res) => { res.status(404).json({ error: 'Roteador não encontrado.', code: 'x' }); })
    .get('/list', fieldLanguage('last_error'), (_req, res) => { res.json([{ at, name: 'Endereço', last_error: 'Esse número não tem WhatsApp.' }]); });
  const get = async (path: string, language?: string) => (await request(server).get(path).set(language ? { 'X-Language': language } : {})).body;

  it('puts messages in English for a panel in English', async () => {
    expect(await get('/error', 'en')).toEqual({ error: 'Router not found.', code: 'x' });
    // A name someone typed is never touched.
    expect(await get('/list', 'en')).toEqual([{ at: at.toISOString(), name: 'Endereço', last_error: "That number isn't on WhatsApp." }]);
  });
  it('leaves them in Portuguese for the rest', async () => {
    for (const language of [undefined, 'pt-BR']) expect((await get('/error', language)).error).toBe('Roteador não encontrado.');
  });
  it('puts upstream messages in Portuguese only for a panel in Portuguese', async () => {
    const finding = { at, name: 'Device not found', message: 'Device not found', title: 'SNMP is enabled', steps: ['Already up to date', 'x'] };
    const up = express().use(errorLanguage)
      .get('/list', (_req, res) => { res.json([finding]); })
      .get('/done', (_req, res) => { res.json({ message: 'SMS sent to 123.' }); });
    const ask = async (path: string, language?: string) => (await request(up).get(path).set(language ? { 'X-Language': language } : {})).body;
    for (const language of [undefined, 'en']) expect(await ask('/list', language)).toEqual([{ ...finding, at: at.toISOString() }]);
    // Names people typed and router log lines stay as they are.
    expect(await ask('/list', 'pt-BR')).toEqual([{ ...finding, at: at.toISOString(), title: 'O SNMP está ativado', steps: ['Já está atualizado', 'x'] }]);
    expect(await ask('/done', 'pt-BR')).toEqual({ message: 'SMS enviado para 123.' });
  });
});
