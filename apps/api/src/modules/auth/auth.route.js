import { Router } from 'express';
import { registerSchema, loginSchema } from './auth.schema.js';
import * as service from './auth.service.js';
import { authenticate } from '../../middleware/auth.js';

const router = Router();

router.post('/register', async (req, res, next) => {
  try {
    const data = registerSchema.parse(req.body);
    const result = await service.register(data);
    res.status(201).json(result);
  } catch (err) {
    next(err);
  }
});

router.post('/login', async (req, res, next) => {
  try {
    const data = loginSchema.parse(req.body);
    const result = await service.login(data);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

router.get('/me', authenticate, async (req, res, next) => {
  try {
    const result = await service.getMe(req.user.id);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

export default router;
