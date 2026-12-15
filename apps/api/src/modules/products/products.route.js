import { Router } from 'express';
import { createProductSchema, updateProductSchema, listQuerySchema } from './products.schema.js';
import * as service from './products.service.js';
import { authenticate, requireActive, requireRole, optionalAuth } from '../../middleware/auth.js';

const router = Router();

// Public list + detail (sanitized projection)
router.get('/', optionalAuth, async (req, res, next) => {
  try {
    const query = listQuerySchema.parse(req.query);
    const products = await service.listPublicProducts(
      { ...query, limit: query.limit + 1 },
      req.user || null
    );
    const hasMore = products.length > query.limit;
    const data = products.slice(0, query.limit);
    res.json({
      data,
      meta: { hasMore, nextOffset: query.offset + data.length },
    });
  } catch (err) {
    next(err);
  }
});

router.get('/:id', optionalAuth, async (req, res, next) => {
  try {
    const product = await service.getProduct(req.params.id, req.user || null);
    res.json({ data: product });
  } catch (err) {
    next(err);
  }
});

// Merchant only
router.post('/', authenticate, requireRole('merchant'), requireActive, async (req, res, next) => {
  try {
    const data = createProductSchema.parse(req.body);
    const product = await service.createProduct(req.user.id, data);
    res.status(201).json({ data: product });
  } catch (err) {
    next(err);
  }
});

router.patch('/:id', authenticate, requireRole('merchant'), requireActive, async (req, res, next) => {
  try {
    const data = updateProductSchema.parse(req.body);
    const product = await service.updateProduct(req.params.id, req.user.id, data);
    res.json({ data: product });
  } catch (err) {
    next(err);
  }
});

router.delete('/:id', authenticate, requireRole('merchant'), requireActive, async (req, res, next) => {
  try {
    const result = await service.deleteProduct(req.params.id, req.user.id);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

router.post('/:id/stock', authenticate, requireRole('merchant'), requireActive, async (req, res, next) => {
  try {
    const delta = Number(req.body.delta);
    if (!Number.isSafeInteger(delta)) {
      return res.status(400).json({ error: 'delta harus bilangan bulat dalam rentang aman' });
    }
    const product = await service.adjustStock(req.params.id, req.user.id, delta);
    res.json({ data: product });
  } catch (err) {
    next(err);
  }
});

export default router;
