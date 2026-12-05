import { Router } from 'express';
import { authenticate, requireRole } from '../../middleware/auth.js';
import { store } from '../../lib/store.js';

const router = Router();

// Stub P1 — daftar merchant untuk kurasi
router.get('/merchants', authenticate, requireRole('curator'), async (req, res, next) => {
  try {
    const merchants = await store.merchants().getAll();
    res.json({ data: merchants, meta: { stage: 'P1' } });
  } catch (err) {
    next(err);
  }
});

router.patch('/merchants/:id/verify', authenticate, requireRole('curator'), async (req, res, next) => {
  try {
    const merchant = await store.merchants().update(req.params.id, {
      verified: Boolean(req.body.verified),
    });
    if (!merchant) return res.status(404).json({ error: 'Merchant tidak ditemukan' });
    res.json({ data: merchant });
  } catch (err) {
    next(err);
  }
});

export default router;
