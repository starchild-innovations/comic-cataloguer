import { Router } from 'express';
import { canEnrich } from '../lib/limits.js';

const router = Router();

router.get('/limits/enrich', async (_req, res, next) => {
  try {
    const r = await canEnrich();
    res.json({ ok: true, data: r });
  } catch (e) { next(e); }
});

export default router;
