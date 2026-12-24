import { Router } from 'express';
import { query, queryOne } from '../config/database';
import { requireAuth, requireAdmin, requireSettingsRead, fleetOnly } from '../middleware/auth';
import { ORGANIZATION_KEY, OrganizationError, parseOrganization, type Organization } from '../utils/organization';
import { internetAllowed } from '../utils/darkSite';
import { alertService } from '../services/AlertService';
import { whatsAppService } from '../services/whatsapp/WhatsAppService';
import { CepLookupError, lookupCep } from '../services/cepLookup';

const router = Router();
router.use(requireAuth);
// The organization behind the whole install, not one site's.
router.use(fleetOnly);

const CEP_SWITCH = 'cep_lookup_enabled';

async function setting<T>(key: string): Promise<T | null> {
  return (await queryOne<{ value: T }>(`SELECT value FROM app_settings WHERE key = $1`, [key]))?.value ?? null;
}

/** Whether an offline device would reach the contacts now, or what is missing. */
async function offlineAlertsState(): Promise<'ready' | 'no_whatsapp' | 'rule_off'> {
  const channel = await whatsAppService.channel();
  if (!channel?.enabled) return 'no_whatsapp';
  const rule = await alertService.getRule('device_offline');
  return rule?.enabled && (!rule.channel_ids || rule.channel_ids.includes(channel.id)) ? 'ready' : 'rule_off';
}

/** GET /api/organization: null until it is filled in */
router.get('/', requireSettingsRead, async (_req, res) => {
  res.json({
    organization: await setting<Organization>(ORGANIZATION_KEY),
    cep_lookup: internetAllowed({ [CEP_SWITCH]: await setting(CEP_SWITCH) }, CEP_SWITCH),
    offline_alerts_state: await offlineAlertsState(),
  });
});

/** PUT /api/organization: replaces the whole record */
router.put('/', requireAdmin, async (req, res) => {
  let organization: Organization;
  try {
    organization = parseOrganization(req.body);
  } catch (err) {
    if (err instanceof OrganizationError) return res.status(400).json({ error: err.message });
    throw err;
  }
  await query(
    `INSERT INTO app_settings (key, value, updated_at) VALUES ($1, $2, NOW())
     ON CONFLICT (key) DO UPDATE SET value = $2, updated_at = NOW()`,
    [ORGANIZATION_KEY, JSON.stringify(organization)]);
  return res.json({ organization });
});

/** GET /api/organization/cep/:cep: the address of a Brazilian postal code */
router.get('/cep/:cep', requireAdmin, async (req, res) => {
  const cep = String(req.params.cep);
  if (!/^\d{8}$/.test(cep)) return res.status(400).json({ error: 'CEP inválido. Ele tem 8 números.' });
  if (!internetAllowed({ [CEP_SWITCH]: await setting(CEP_SWITCH) }, CEP_SWITCH)) {
    return res.status(403).json({ error: 'A consulta de CEP está desligada em Configurações, Modo sem internet.' });
  }
  try {
    return res.json(await lookupCep(cep));
  } catch (err) {
    if (err instanceof CepLookupError) return res.status(err.status).json({ error: err.message });
    throw err;
  }
});

export default router;
