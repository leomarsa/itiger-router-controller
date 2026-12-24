let currentUser: Record<string, unknown> = {};
jest.mock('../../middleware/auth', () => ({
  ...jest.requireActual('../../middleware/auth'),
  requireAuth: (req: { user?: unknown }, _res: unknown, next: () => void) => { req.user = currentUser; next(); },
}));
const store = new Map<string, unknown>();
jest.mock('../../config/database', () => ({
  query: jest.fn(async (_sql: string, [key, value]: [string, string]) => { store.set(key, JSON.parse(value)); return []; }),
  queryOne: jest.fn(async (_sql: string, [key]: [string]) => (store.has(key) ? { value: store.get(key) } : null)),
}));
jest.mock('../../services/cepLookup', () => ({
  ...jest.requireActual('../../services/cepLookup'), lookupCep: jest.fn(),
}));

const channel = jest.fn();
const getRule = jest.fn();
jest.mock('../../services/whatsapp/WhatsAppService', () => ({ whatsAppService: { channel: () => channel() } }));
jest.mock('../../services/AlertService', () => ({ alertService: { getRule: () => getRule() } }));

import express from 'express';
import request from 'supertest';
import router from '../organization';
import { CepLookupError, lookupCep } from '../../services/cepLookup';

const app = express().use(express.json()).use('/api/organization', router);
const lookup = lookupCep as jest.MockedFunction<typeof lookupCep>;
const org = { country: 'BR', legal_name: 'Empresa Exemplo Ltda', coordinator_name: 'Ana', coordinator_whatsapp: '+5565999991234' };

beforeEach(() => { store.clear(); lookup.mockReset(); channel.mockResolvedValue(null); getRule.mockResolvedValue({ enabled: true, channel_ids: null }); currentUser = { userId: 1, username: 'a', role: 'admin' }; });

describe('/api/organization', () => {
  it('is empty until saved, then gives back what was saved', async () => {
    expect((await request(app).get('/api/organization')).body).toEqual({ organization: null, cep_lookup: true, offline_alerts_state: 'no_whatsapp' });
    expect((await request(app).put('/api/organization').send(org)).status).toBe(200);
    expect((await request(app).get('/api/organization')).body.organization).toMatchObject({ ...org, coordinator_whatsapp: '5565999991234' });
  });
  it('says what is wrong and saves nothing', async () => {
    const res = await request(app).put('/api/organization').send({ ...org, tax_id: '1' });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/CNPJ/);
    expect(store.size).toBe(0);
  });
  it('lets operators read and only fleet admins write', async () => {
    currentUser = { userId: 2, username: 'o', role: 'operator' };
    expect((await request(app).get('/api/organization')).status).toBe(200);
    expect((await request(app).put('/api/organization').send(org)).status).toBe(403);
    expect((await request(app).get('/api/organization/cep/01001000')).status).toBe(403);
    currentUser = { userId: 3, username: 'v', role: 'viewer' };
    expect((await request(app).get('/api/organization')).status).toBe(403);
  });
  it('says whether an offline device would reach the contacts', async () => {
    const state = async () => (await request(app).get('/api/organization')).body.offline_alerts_state;
    channel.mockResolvedValue({ id: 7, enabled: false });
    expect(await state()).toBe('no_whatsapp');
    channel.mockResolvedValue({ id: 7, enabled: true });
    expect(await state()).toBe('ready');
    getRule.mockResolvedValue({ enabled: true, channel_ids: [3] });
    expect(await state()).toBe('rule_off');
    getRule.mockResolvedValue({ enabled: false, channel_ids: null });
    expect(await state()).toBe('rule_off');
  });
  it('looks a CEP up, unless that is switched off', async () => {
    const address = { street: 'Praça da Sé', district: 'Sé', city: 'São Paulo', region: 'SP' };
    lookup.mockResolvedValue(address);
    expect((await request(app).get('/api/organization/cep/01001000')).body).toEqual(address);
    expect((await request(app).get('/api/organization/cep/0100100x')).status).toBe(400);
    store.set('cep_lookup_enabled', false);
    expect((await request(app).get('/api/organization/cep/01001000')).status).toBe(403);
    expect(lookup).toHaveBeenCalledTimes(1);
  });
  it('passes on that a CEP does not exist', async () => {
    lookup.mockRejectedValue(new CepLookupError('CEP não encontrado.', 404));
    const res = await request(app).get('/api/organization/cep/99999999');
    expect(res.status).toBe(404);
    expect(res.body.error).toBe('CEP não encontrado.');
  });
});
