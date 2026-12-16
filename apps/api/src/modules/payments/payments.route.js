import { Router } from 'express';
import { z } from 'zod';
import { authenticate } from '../../middleware/auth.js';
import * as ordersService from '../orders/orders.service.js';

const router = Router();

const simulateSchema = z.object({
  action: z.enum(['pay', 'pay_delayed_webhook', 'expire_now', 'uncertain', 'fail']),
});

// Webhook otomatis dari payment gateway (Midtrans / Simulator)
router.post('/webhook', async (req, res, next) => {
  try {
    const result = await ordersService.handlePaymentWebhook(req.body || {});
    res.json({ data: result });
  } catch (err) {
    next(err);
  }
});

// Endpoint simulasi sandbox untuk pengujian live demo (hanya aktif untuk provider 'simulator')
router.post('/simulate/:orderId', authenticate, async (req, res, next) => {
  try {
    const { action } = simulateSchema.parse(req.body || {});
    const order = await ordersService.simulateQrisEvent(req.params.orderId, req.user, action);
    res.json({ data: order });
  } catch (err) {
    next(err);
  }
});

export default router;
