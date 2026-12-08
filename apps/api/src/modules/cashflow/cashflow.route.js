import { Router } from 'express';
import { createCashflowSchema, listQuerySchema } from './cashflow.schema.js';
import * as service from './cashflow.service.js';
import { authenticate, requireActive, requireRole } from '../../middleware/auth.js';

const router = Router();

// Endpoint publik read-only untuk KPI Beranda
router.get('/impact', async (req, res, next) => {
  try {
    const impact = await service.getImpactSummary();
    res.json({ data: impact });
  } catch (err) {
    next(err);
  }
});

router.use(authenticate, requireRole('merchant'));

router.get('/', async (req, res, next) => {
  try {
    const query = listQuerySchema.parse(req.query);
    const data = await service.listCashflows(req.user.id, query);
    res.json({ data });
  } catch (err) {
    next(err);
  }
});

router.get('/summary', async (req, res, next) => {
  try {
    const summary = await service.getSummary(req.user.id);
    res.json({ data: summary });
  } catch (err) {
    next(err);
  }
});

router.post('/', requireActive, async (req, res, next) => {
  try {
    const data = createCashflowSchema.parse(req.body);
    const item = await service.createCashflow(req.user.id, data);
    res.status(201).json({ data: item });
  } catch (err) {
    next(err);
  }
});

router.delete('/:id', requireActive, async (req, res, next) => {
  try {
    const result = await service.deleteCashflow(req.params.id, req.user.id);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

export default router;
