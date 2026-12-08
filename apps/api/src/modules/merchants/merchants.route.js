import { Router } from 'express';
import * as service from './merchants.service.js';

const router = Router();

router.get('/', async (req, res, next) => {
  try {
    const data = await service.listPublicMerchants(req.query);
    res.json({ data });
  } catch (err) {
    next(err);
  }
});

router.get('/:id', async (req, res, next) => {
  try {
    const data = await service.getPublicMerchantStore(req.params.id);
    res.json({ data });
  } catch (err) {
    next(err);
  }
});

export default router;
