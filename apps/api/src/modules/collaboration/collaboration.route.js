import { Router } from 'express';
import { authenticate, optionalAuth, requireActive, requireRole } from '../../middleware/auth.js';
import {
  createCollaborationSchema,
  listCollaborationQuerySchema,
  updateCollaborationStatusSchema,
} from './collaboration.schema.js';
import * as service from './collaboration.service.js';

const router = Router();

router.get('/', optionalAuth, async (req, res, next) => {
  try {
    const query = listCollaborationQuerySchema.parse(req.query);
    const data = await service.listCollaborations(query, req.user || null);
    res.json({ data, meta: { stage: 'P1' } });
  } catch (err) {
    next(err);
  }
});

router.get('/partners', authenticate, requireRole('merchant', 'admin', 'curator'), async (req, res, next) => {
  try {
    const data = await service.listPotentialPartners(req.user.id);
    res.json({ data });
  } catch (err) {
    next(err);
  }
});

router.get('/:id', optionalAuth, async (req, res, next) => {
  try {
    const data = await service.getCollaboration(req.params.id);
    res.json({ data });
  } catch (err) {
    next(err);
  }
});

router.post('/', authenticate, requireRole('merchant'), requireActive, async (req, res, next) => {
  try {
    const body = createCollaborationSchema.parse(req.body);
    const data = await service.createCollaboration(req.user, body);
    res.status(201).json({ data });
  } catch (err) {
    next(err);
  }
});

router.patch('/:id/status', authenticate, requireRole('merchant', 'admin', 'curator'), requireActive, async (req, res, next) => {
  try {
    const { status } = updateCollaborationStatusSchema.parse(req.body);
    const data = await service.updateCollaborationStatus(req.params.id, req.user, status);
    res.json({ data });
  } catch (err) {
    next(err);
  }
});

export default router;
