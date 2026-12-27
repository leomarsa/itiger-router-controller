import { Router, type Request, type Response } from 'express';
import { query } from '../config/database';
import { requireAuth, requireAdmin, requireSettingsRead, fleetOnly } from '../middleware/auth';
import { rateLimitRedis } from '../middleware/rateLimitRedis';
import {
  loadSmsConfig, parseBaseUrl, parseDailyLimit, parsePhone, parseSender, removeSmsConfig, saveSmsConfig, SmsInputError,
} from '../services/sms/config';
import { SmsError } from '../services/sms/infobipClient';
import { refreshDeliveries, sendSmsNow } from '../services/sms/smsService';
import { forgetCodeStatus } from '../services/codeStatus';
import { stranded } from '../services/phoneCodes';
import { companyLanguage, fieldLanguage } from '../utils/language';

const router = Router();
router.use(requireAuth);
router.use(fleetOnly);
router.use(fieldLanguage('last_error'));

const MASK = '••••••••';
const DEFAULT_LIMIT = 100;

const handle = (fn: (req: Request, res: Response) => Promise<unknown>) => async (req: Request, res: Response) => {
  try {
    await fn(req, res);
  } catch (err) {
    if (err instanceof SmsInputError || err instanceof SmsError) res.status(400).json({ error: err.message });
    else throw err;
  }
};

/** GET /api/sms */
router.get('/', requireSettingsRead, handle(async (_req, res) => {
  const c = await loadSmsConfig();
  res.json({
    configured: !!c, base_url: c?.base_url ?? '', sender: c?.sender ?? '', daily_limit: c?.daily_limit ?? DEFAULT_LIMIT, api_key: c ? MASK : '',
  });
}));

/** PUT /api/sms */
router.put('/', requireAdmin, handle(async (req, res) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const saved = await loadSmsConfig();
  const base_url = parseBaseUrl(body.base_url);
  const typed = typeof body.api_key === 'string' && body.api_key !== MASK ? body.api_key.trim() : '';
  if (/[^\x21-\x7e]/.test(typed) || typed.length > 500) throw new SmsInputError('A chave (API key) tem um caractere inválido.');
  // The saved key only goes to the address it was saved for.
  if (!typed && saved && saved.base_url !== base_url) throw new SmsInputError('O endereço da API mudou. Digite a chave (API key) de novo.');
  const api_key = typed || saved?.api_key;
  if (!api_key) throw new SmsInputError('Informe a chave (API key).');
  await saveSmsConfig({ base_url, api_key, sender: parseSender(body.sender), daily_limit: parseDailyLimit(body.daily_limit ?? DEFAULT_LIMIT) });
  forgetCodeStatus();
  res.json({ ok: true });
}));

/** DELETE /api/sms */
router.delete('/', requireAdmin, handle(async (_req, res) => {
  const n = await stranded('sms');
  if (n > 0) return res.status(409).json({ error: `Usuários que recebem o segundo fator no celular: ${n}. Desligue o segundo fator deles antes, ou eles não conseguem entrar.` });
  await removeSmsConfig();
  forgetCodeStatus();
  return res.status(204).end();
}));

/** POST /api/sms/test */
router.post('/test', requireAdmin, rateLimitRedis({ windowSec: 60, max: 5, keyPrefix: 'sms-test' }), handle(async (req, res) => {
  const phone = parsePhone(req.body?.phone);
  await sendSmsNow('test', phone, await companyLanguage() === 'en' ? 'iTiger: SMS is working.' : 'iTiger: o envio de SMS esta funcionando.');
  res.json({ ok: true });
}));

/** GET /api/sms/messages: the last ones, with what Infobip says of their delivery */
router.get('/messages', requireSettingsRead, handle(async (_req, res) => {
  await refreshDeliveries();
  res.json(await query(`SELECT id, kind, phone, status, last_error, created_at FROM sms_messages ORDER BY id DESC LIMIT 20`));
}));

export default router;
