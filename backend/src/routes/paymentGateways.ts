import { Router, type Request, type Response } from 'express';
import { requireAdmin, requireAuth } from '../middleware/auth';
import { rateLimitRedis } from '../middleware/rateLimitRedis';
import { listGateways, removeGateway, saveGateway, testGateway } from '../services/payments/gateways';
import { PaymentError } from '../services/payments/providers';
import { fieldLanguage } from '../utils/language';
import { guardIdParams } from '../utils/siteAccess';

/** Settings, Payment gateway: who can point the money somewhere is a fleet admin, for reading too. */
const router = Router();
router.use(requireAuth);
router.use(requireAdmin);
router.use(fieldLanguage('check_error'));
guardIdParams(router, ['id']);
const NOT_FOUND = 'Conta não encontrada.';
// Each save and test calls the gateway.
const calls = rateLimitRedis({ windowSec: 60, max: 10, keyPrefix: 'payment-gateway' });

const handle = (fn: (req: Request, res: Response) => Promise<unknown>) => async (req: Request, res: Response) => {
  try {
    const result = await fn(req, res);
    if (result) res.json(result);
    else res.status(404).json({ error: NOT_FOUND });
  } catch (err) {
    if (err instanceof PaymentError) res.status(400).json({ error: err.message });
    else throw err;
  }
};
const body = (req: Request) => (req.body ?? {}) as Record<string, unknown>;

router.get('/', handle(() => listGateways()));
router.post('/', calls, handle((req, res) => { res.status(201); return saveGateway(body(req), null); }));
router.put('/:id', calls, handle((req) => saveGateway(body(req), Number(req.params.id))));
router.post('/:id/test', calls, handle((req) => testGateway(Number(req.params.id))));
router.delete('/:id', handle(async (req) => await removeGateway(Number(req.params.id)) && { ok: true }));

export default router;
