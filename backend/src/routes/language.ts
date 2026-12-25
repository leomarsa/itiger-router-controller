import { Router, type Request, type Response } from 'express';
import { requireAuth } from '../middleware/auth';
import { queryOne } from '../config/database';
import { companyLanguage, isLanguage } from '../utils/language';

const router = Router();
router.use(requireAuth);
router.use((_req, res, next) => { res.setHeader('Cache-Control', 'no-store'); next(); });

const answer = async (language: unknown) => ({ language: isLanguage(language) ? language : null, company_language: await companyLanguage() });

// Every account reads and changes only its own language, viewers included.
router.get('/', async (req: Request, res: Response) => {
  const row = await queryOne<{ language: string | null }>(`SELECT language FROM users WHERE id = $1`, [req.user!.userId]);
  if (!row) return res.status(404).json({ error: 'Account not found.' });
  return res.json(await answer(row.language));
});

router.put('/', async (req: Request, res: Response) => {
  const language: unknown = req.body?.language;
  if (!isLanguage(language)) return res.status(400).json({ error: 'language must be pt-BR or en.' });
  const row = await queryOne<{ language: string }>(`UPDATE users SET language = $1 WHERE id = $2 RETURNING language`, [language, req.user!.userId]);
  if (!row) return res.status(404).json({ error: 'Account not found.' });
  return res.json(await answer(row.language));
});

export default router;
