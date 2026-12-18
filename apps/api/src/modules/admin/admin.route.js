import { Router } from 'express';
import { authenticate, requireRole } from '../../middleware/auth.js';
import { moderationReasonSchema } from './admin.schema.js';
import * as service from './admin.service.js';

const router = Router();

router.use(authenticate, requireRole('admin', 'curator'));

router.get('/users', async (req, res, next) => {
  try {
    res.json({ data: await service.listUsers() });
  } catch (error) {
    next(error);
  }
});

router.post('/users/:id/warning', async (req, res, next) => {
  try {
    const { reason } = moderationReasonSchema.parse(req.body);
    res.status(201).json({ data: await service.warnUser(req.user.id, req.params.id, reason) });
  } catch (error) {
    next(error);
  }
});

router.post('/users/:id/suspend', async (req, res, next) => {
  try {
    const { reason } = moderationReasonSchema.parse(req.body);
    res.status(201).json({ data: await service.suspendUser(req.user.id, req.params.id, reason) });
  } catch (error) {
    next(error);
  }
});

router.post('/users/:id/reactivate', async (req, res, next) => {
  try {
    const { reason } = moderationReasonSchema.parse(req.body);
    res.json({ data: await service.reactivateUser(req.user.id, req.params.id, reason) });
  } catch (error) {
    next(error);
  }
});

export default router;
