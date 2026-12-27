import { Router, type Request, type Response } from 'express';
import { query } from '../config/database';
import { requireAuth, requireAdmin, requireSettingsRead, fleetOnly } from '../middleware/auth';
import { forgetCodeStatus } from '../services/codeStatus';
import { stranded } from '../services/phoneCodes';
import { isSealed } from '../utils/sealed';
import { queryLimit } from '../utils/queryLimit';
import { organizationContacts, whatsAppService } from '../services/whatsapp/WhatsAppService';
import {
  normalizeNumber, parseRecipients, parseServerUrl, parseTemplates, readConfig, WhatsAppInputError, type WhatsAppConfig,
} from '../services/whatsapp/config';
import { resolveRecipients } from '../services/whatsapp/recipients';
import { connectedAccount, connectionState, EvolutionError, listGroups, pairingQr } from '../services/whatsapp/evolutionClient';
import { companyLanguage, fieldLanguage, requestLanguage } from '../utils/language';
import { defaultTemplate, EVENT_TYPES, eventNames, renderAlert, VARIABLES } from '../services/whatsapp/messages';

const router = Router();
router.use(requireAuth);
// The numbers and the message log cover the whole fleet.
router.use(fleetOnly);
router.use(fieldLanguage('last_error'));

const MASK = '••••••••';

/** Runs a handler and turns what the person can fix into a 400 with its message. */
const handle = (fn: (req: Request, res: Response) => Promise<unknown>) => async (req: Request, res: Response) => {
  try {
    await fn(req, res);
  } catch (err) {
    if (err instanceof WhatsAppInputError || err instanceof EvolutionError) res.status(400).json({ error: err.message });
    else throw err;
  }
};

async function savedConfig(): Promise<WhatsAppConfig> {
  const channel = await whatsAppService.channel();
  if (!channel) throw new WhatsAppInputError('Salve a conexão com a Evolution API primeiro.');
  return channel.config;
}

/** GET /api/whatsapp: the settings, and what the page needs to edit them */
router.get('/', requireSettingsRead, handle(async (req, res) => {
  const language = requestLanguage(req);
  const channel = await whatsAppService.channel();
  const config = channel?.config ?? readConfig({});
  res.json({
    configured: channel !== null,
    enabled: channel?.enabled ?? true,
    ...config,
    recipients: await resolveRecipients(config.recipients),
    api_key: config.api_key ? MASK : '',
    organization_contacts: await organizationContacts(language),
    events: eventNames(language),
    // What goes out, so in the company's language and not the reader's.
    default_template: defaultTemplate(await companyLanguage()),
    variables: VARIABLES,
  });
}));

/** PUT /api/whatsapp: only the parts sent are changed */
router.put('/', requireAdmin, handle(async (req, res) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const channel = await whatsAppService.channel();
  const next: WhatsAppConfig = channel?.config ?? readConfig({});
  const oldServer = next.server_url;

  if (body.server_url !== undefined || !channel) next.server_url = parseServerUrl(body.server_url);
  if (body.instance !== undefined || !channel) {
    next.instance = typeof body.instance === 'string' ? body.instance.trim() : '';
    if (!next.instance || next.instance.length > 200) throw new WhatsAppInputError('Informe o nome da instância.');
  }
  const key = typeof body.api_key === 'string' && body.api_key !== MASK ? body.api_key.trim() : '';
  // An encrypted value copied from elsewhere would be decrypted and sent (GHSA-qm4w-hmcg-7rq9).
  if (isSealed(key)) throw new WhatsAppInputError('Digite a própria chave (API key).');
  if (key) next.api_key = key;
  // The saved key only goes to the server it was saved for; see DESTINATION_KEYS.
  else if (channel && next.server_url !== oldServer) throw new WhatsAppInputError('O servidor mudou. Digite a chave (API key) de novo.');
  if (!next.api_key) throw new WhatsAppInputError('Informe a chave (API key).');
  if (/[^\x21-\x7e]/.test(next.api_key)) throw new WhatsAppInputError('A chave (API key) tem um caractere inválido.');

  if (body.recipients !== undefined) next.recipients = parseRecipients(body.recipients);
  if (body.templates !== undefined) next.templates = parseTemplates(body.templates, EVENT_TYPES);
  await whatsAppService.save(next, body.enabled !== undefined ? Boolean(body.enabled) : channel?.enabled ?? true);
  forgetCodeStatus();
  whatsAppService.kick();
  res.json({ ok: true });
}));

/** DELETE /api/whatsapp */
router.delete('/', requireAdmin, handle(async (_req, res) => {
  const n = await stranded('whatsapp');
  if (n > 0) return res.status(409).json({ error: `Usuários que recebem o segundo fator no celular: ${n}. Desligue o segundo fator deles antes, ou eles não conseguem entrar.` });
  await whatsAppService.remove();
  forgetCodeStatus();
  return res.status(204).end();
}));

/** GET /api/whatsapp/status: whether the phone is connected, asked now */
router.get('/status', requireSettingsRead, handle(async (_req, res) => {
  const config = await savedConfig();
  try {
    const state = await connectionState(config);
    const account = state === 'open' ? await connectedAccount(config).catch(() => null) : null;
    res.json({ state, number: account?.number ?? null, profile: account?.profile ?? null, error: null });
  } catch (err) {
    if (!(err instanceof EvolutionError)) throw err;
    res.json({ state: 'error', number: null, profile: null, error: err.message });
  }
}));

/** POST /api/whatsapp/connect: a QR code to pair the phone */
router.post('/connect', requireAdmin, handle(async (_req, res) => {
  res.json({ qr: await pairingQr(await savedConfig()) });
}));

/** GET /api/whatsapp/groups: the phone's groups, to pick one as a recipient */
router.get('/groups', requireAdmin, handle(async (_req, res) => {
  res.json(await listGroups(await savedConfig()));
}));

/** POST /api/whatsapp/test */
router.post('/test', requireAdmin, handle(async (req, res) => {
  const number = normalizeNumber(typeof req.body?.number === 'string' ? req.body.number : '');
  const name = typeof req.body?.name === 'string' ? req.body.name.trim().slice(0, 100) : '';
  await whatsAppService.sendTest(number, name || number);
  res.json({ ok: true });
}));

/** POST /api/whatsapp/preview: a template filled with an example */
router.post('/preview', requireSettingsRead, handle(async (req, res) => {
  const eventType = String(req.body?.event_type ?? 'default');
  const templates = parseTemplates({ default: req.body?.template }, EVENT_TYPES);
  const language = await companyLanguage();
  res.json({
    text: renderAlert(templates, {
      eventType: EVENT_TYPES.has(eventType) ? eventType : 'device_offline',
      message: EVENT_TYPES.has(eventType) && eventType !== 'device_offline' ? (language === 'en' ? 'What happened.' : 'Descrição do que aconteceu.') : 'RB-Centro is offline: timeout',
      deviceName: 'RB-Centro', at: new Date(), timeZone: 'America/Sao_Paulo',
    }, language),
  });
}));

/** GET /api/whatsapp/messages?status=&before=&limit= */
router.get('/messages', requireSettingsRead, handle(async (req, res) => {
  const status = ['queued', 'sent', 'failed'].find((s) => s === req.query.status) ?? null;
  const before = /^\d{1,18}$/.test(String(req.query.before ?? '')) ? String(req.query.before) : null;
  res.json(await query(
    `SELECT id, event_type, device_name, recipient_name, number, text, status, attempts, last_error, created_at, sent_at
       FROM whatsapp_messages
      WHERE ($1::text IS NULL OR status = $1) AND ($2::bigint IS NULL OR id < $2)
      ORDER BY id DESC LIMIT $3`, [status, before, queryLimit(req.query.limit, 25, 100)]));
}));

/** POST /api/whatsapp/messages/:id/retry: try a failed message again */
router.post('/messages/:id/retry', requireAdmin, handle(async (req, res) => {
  const id = String(req.params.id);
  if (!/^\d{1,18}$/.test(id)) return res.status(404).json({ error: 'Mensagem não encontrada.' });
  // created_at moves too: the 24-hour limit counts from this new try.
  const rows = await query(
    `UPDATE whatsapp_messages SET status = 'queued', attempts = 0, last_error = NULL, next_attempt_at = NOW(), created_at = NOW()
      WHERE id = $1 AND status = 'failed' RETURNING id`, [id]);
  if (rows.length === 0) return res.status(404).json({ error: 'Mensagem não encontrada.' });
  whatsAppService.kick();
  return res.json({ ok: true });
}));

export default router;
