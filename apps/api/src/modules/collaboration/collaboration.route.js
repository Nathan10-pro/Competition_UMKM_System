import { Router } from 'express';
import { authenticate, requireRole } from '../../middleware/auth.js';
import { store } from '../../lib/store.js';

const router = Router();

// Stub P1 — list kolaborasi
router.get('/', authenticate, async (req, res, next) => {
  try {
    let items = await store.collaborations().getAll();
    if (req.user.role === 'merchant') {
      items = items.filter(
        (c) => c.initiatorId === req.user.id || c.partnerIds?.includes(req.user.id)
      );
    }
    res.json({ data: items, meta: { stage: 'P1' } });
  } catch (err) {
    next(err);
  }
});

router.get('/:id', authenticate, async (req, res, next) => {
  try {
    const item = await store.collaborations().getById(req.params.id);
    if (!item) return res.status(404).json({ error: 'Kolaborasi tidak ditemukan' });
    res.json({ data: item });
  } catch (err) {
    next(err);
  }
});

export default router;
