import { Router, type Request, type Response } from 'express';
import { requireAdmin, requireAuth } from '../middleware/auth';
import { createStarterPlans, listPlans, orderPlans, PlanError, removePlan, savePlan } from '../services/hotspotPlans';
import { pagesWithoutTimeTerms } from '../services/guestPortal/store';
import { guardIdParams } from '../utils/siteAccess';

/** Guest Wi-Fi, Plans: prices count for every place, so they are the fleet admin's. */
const router = Router();
router.use(requireAuth);
router.use(requireAdmin);
guardIdParams(router, ['id']);

const handle = (fn: (req: Request, res: Response) => Promise<unknown>) => async (req: Request, res: Response) => {
  try {
    const result = await fn(req, res);
    if (result) res.json(result);
    else res.status(404).json({ error: 'Plano não encontrado.' });
  } catch (err) {
    if (err instanceof PlanError) res.status(400).json({ error: err.message });
    else throw err;
  }
};
const body = (req: Request) => (req.body ?? {}) as Record<string, unknown>;

router.get('/', handle(() => listPlans()));
router.get('/old-pages', handle(() => pagesWithoutTimeTerms()));
router.post('/order', handle((req) => orderPlans(body(req).ids)));
router.post('/starter', handle(() => createStarterPlans()));
router.post('/', handle((req, res) => { res.status(201); return savePlan(body(req), null); }));
router.put('/:id', handle((req) => savePlan(body(req), Number(req.params.id))));
router.delete('/:id', handle(async (req) => await removePlan(Number(req.params.id)) && { ok: true }));

export default router;
