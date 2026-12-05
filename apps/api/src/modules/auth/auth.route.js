import { Router } from 'express';
import { registerSchema } from './auth.schema.js';
import * as service from './auth.service.js';
import { authenticate, verifyFirebaseToken } from '../../middleware/auth.js';

const router = Router();

router.post('/register', verifyFirebaseToken, async (req, res, next) => {
  try {
    const data = registerSchema.parse(req.body);
    const result = await service.register(req.firebaseUser, data);
    res.status(201).json(result);
  } catch (err) {
    next(err);
  }
});

router.post('/login', authenticate, (req, res) => {
  res.json({ user: req.user });
});

router.get('/me', authenticate, async (req, res, next) => {
  try {
    const result = await service.getMe(req.user.id);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

router.post('/logout', authenticate, async (req, res, next) => {
  try {
    const result = await service.logout(req.firebaseUser);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

export default router;
