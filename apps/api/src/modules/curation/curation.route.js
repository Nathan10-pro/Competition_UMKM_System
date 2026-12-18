import { Router } from 'express';
import { authenticate, requireRole } from '../../middleware/auth.js';
import { store } from '../../lib/store.js';

const router = Router();

// Stub P1 — daftar merchant untuk kurasi
router.get('/merchants', authenticate, requireRole('admin', 'curator'), async (req, res, next) => {
  try {
    const merchants = await store.merchants().getAll();
    res.json({ data: merchants, meta: { stage: 'P1' } });
  } catch (err) {
    next(err);
  }
});

router.patch('/merchants/:id/verify', authenticate, requireRole('admin', 'curator'), async (req, res, next) => {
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

const VALID_ROLES = new Set(['buyer', 'merchant', 'admin', 'curator']);

router.get('/users', authenticate, requireRole('admin', 'curator'), async (req, res, next) => {
  try {
    const users = await store.users().getAll();
    const data = users
      .map(({ password, ...safe }) => safe)
      .sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));
    res.json({ data });
  } catch (err) {
    next(err);
  }
});

router.patch('/users/:id/role', authenticate, requireRole('admin', 'curator'), async (req, res, next) => {
  try {
    const role = String(req.body?.role || '').trim();
    if (!VALID_ROLES.has(role)) {
      return res.status(400).json({ error: 'Role tidak valid. Pilih buyer, merchant, atau admin' });
    }
    if (req.params.id === req.user.id && role !== 'admin' && role !== 'curator') {
      return res.status(400).json({ error: 'Tidak dapat menurunkan role akun Anda sendiri' });
    }

    const updated = await store.users().update(req.params.id, { role });
    if (!updated) return res.status(404).json({ error: 'User tidak ditemukan' });

    if (role === 'merchant' && !(await store.merchants().getById(req.params.id))) {
      await store.merchants().create({
        id: req.params.id,
        userId: req.params.id,
        businessName: updated.name || 'UMKM Baru',
        city: 'Indonesia',
        category: 'Umum',
        description: '',
        verified: false,
      });
    }

    const { password, ...safe } = updated;
    res.json({ data: safe });
  } catch (err) {
    next(err);
  }
});

export default router;
