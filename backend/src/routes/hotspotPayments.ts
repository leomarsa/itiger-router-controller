import { Router } from 'express';
import { requireAdmin, requireAuth } from '../middleware/auth';
import { checkPayment, finance, listPayments, PaymentFilterError } from '../services/hotspotPayments';
import { PaymentError } from '../services/payments/providers';
import { guardIdParams } from '../utils/siteAccess';

/** Guest Wi-Fi, Payments and Finance: whoever decides where the money goes sees it, the fleet admin. */
const router = Router();
router.use(requireAuth);
router.use(requireAdmin);
guardIdParams(router, ['id']);

// A POST, so that a code being looked for never lands in an address or a server log.
router.post('/search', async (req, res) => {
  try {
    res.json(await listPayments((req.body ?? {}) as Record<string, unknown>));
  } catch (err) {
    if (!(err instanceof PaymentFilterError)) throw err;
    res.status(400).json({ error: err.message });
  }
});

router.post('/finance', async (req, res) => {
  try {
    res.json(await finance((req.body ?? {}) as Record<string, unknown>));
  } catch (err) {
    if (!(err instanceof PaymentFilterError)) throw err;
    res.status(400).json({ error: err.message });
  }
});

router.post('/:id/check', async (req, res) => {
  try {
    const payment = await checkPayment(Number(req.params.id));
    if (payment) res.json(payment);
    else res.status(404).json({ error: 'Venda não encontrada.' });
  } catch (err) {
    if (!(err instanceof PaymentError)) throw err;
    res.status(502).json({ error: err.message });
  }
});

export default router;
