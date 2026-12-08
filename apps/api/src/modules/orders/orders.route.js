import { Router } from 'express';
import { createOrderSchema, createPosOrderSchema, updateStatusSchema } from './orders.schema.js';
import * as service from './orders.service.js';
import { authenticate, requireActive, requireRole } from '../../middleware/auth.js';

const router = Router();

router.post('/pos', authenticate, requireRole('merchant'), requireActive, async (req, res, next) => {
  try {
    const data = createPosOrderSchema.parse(req.body);
    const order = await service.createPosOrder(req.user.id, data);
    res.status(201).json({ data: order });
  } catch (err) {
    next(err);
  }
});

// Buyer: buat pesanan
router.post('/', authenticate, requireRole('buyer'), requireActive, async (req, res, next) => {
  try {
    const data = createOrderSchema.parse(req.body);
    const order = await service.createOrder(req.user.id, data);
    res.status(201).json({ data: order });
  } catch (err) {
    next(err);
  }
});

router.post('/:id/confirm-payment', authenticate, requireRole('merchant'), async (req, res, next) => {
  try {
    const order = await service.confirmMarketplacePayment(req.user.id, req.params.id);
    res.json({ data: order });
  } catch (err) {
    next(err);
  }
});

// List pesanan (buyer lihat miliknya, merchant lihat masukannya)
router.get('/', authenticate, async (req, res, next) => {
  try {
    const filters = {};
    if (req.user.role === 'buyer') filters.buyerId = req.user.id;
    if (req.user.role === 'merchant') filters.merchantId = req.user.id;
    if (req.query.status) filters.status = req.query.status;

    const orders = await service.listOrders(filters);
    res.json({ data: orders });
  } catch (err) {
    next(err);
  }
});

router.get('/:id', authenticate, async (req, res, next) => {
  try {
    const order = await service.getOrder(req.params.id, req.user);
    res.json({ data: order });
  } catch (err) {
    next(err);
  }
});

// Merchant atau Buyer (batal pending) update status
router.patch('/:id/status', authenticate, requireRole('merchant', 'buyer'), async (req, res, next) => {
  try {
    const { status, reason } = updateStatusSchema.parse(req.body);
    const order = await service.updateStatus(req.params.id, req.user, status, reason);
    res.json({ data: order });
  } catch (err) {
    next(err);
  }
});

export default router;
