import { Router } from 'express';
import { authenticate, requireRole } from '../../middleware/auth.js';
import * as service from './reports.service.js';

const router = Router();

router.get('/impact', authenticate, requireRole('merchant'), async (req, res, next) => {
  try {
    const data = await service.getMerchantImpactReport(req.user.id);
    res.json({ data });
  } catch (err) {
    next(err);
  }
});

export default router;
