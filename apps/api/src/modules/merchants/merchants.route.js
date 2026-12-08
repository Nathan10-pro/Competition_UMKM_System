import { Router } from 'express';
import { authenticate, optionalAuth, requireActive, requireRole } from '../../middleware/auth.js';
import { paymentProfileSchema } from './merchants.schema.js';
import * as service from './merchants.service.js';

const router = Router();

router.get('/me/payment-profile', authenticate, requireRole('merchant'), async (req, res, next) => {
  try {
    res.json({ data: await service.getPaymentProfile(req.user.id) });
  } catch (err) {
    next(err);
  }
});

router.put('/me/payment-profile', authenticate, requireRole('merchant'), requireActive, async (req, res, next) => {
  try {
    const data = paymentProfileSchema.parse(req.body);
    res.json({ data: await service.updatePaymentProfile(req.user.id, data) });
  } catch (err) {
    next(err);
  }
});

router.get('/', optionalAuth, async (req, res, next) => {
  try {
    const data = await service.listPublicMerchants(req.query, req.user || null);
    res.json({ data });
  } catch (err) {
    next(err);
  }
});

router.get('/:id', optionalAuth, async (req, res, next) => {
  try {
    const data = await service.getPublicMerchantStore(req.params.id, req.user || null);
    res.json({ data });
  } catch (err) {
    next(err);
  }
});

export default router;
