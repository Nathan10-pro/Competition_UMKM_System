import { getFirebaseAuth } from '../lib/firebase.js';
import { store } from '../lib/store.js';
import { AppError } from './error.js';

const INVALID_TOKEN_CODES = new Set([
  'auth/argument-error',
  'auth/id-token-expired',
  'auth/id-token-revoked',
  'auth/invalid-id-token',
  'auth/user-disabled',
]);

async function decodeFirebaseUser(req) {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    throw new AppError('Token Firebase tidak ditemukan', 401);
  }

  try {
    const decoded = await getFirebaseAuth().verifyIdToken(header.slice(7), true);
    return {
      uid: decoded.uid,
      email: decoded.email || '',
      emailVerified: decoded.email_verified === true,
      name: decoded.name || '',
    };
  } catch (error) {
    if (INVALID_TOKEN_CODES.has(error.code)) {
      throw new AppError('Token tidak valid, kadaluarsa, atau sudah dicabut', 401);
    }
    throw error;
  }
}

function attachProfile(req, profile) {
  req.user = {
    id: profile.id,
    email: profile.email,
    role: profile.role,
    name: profile.name,
    status: profile.status || 'active',
    suspensionEndsAt: profile.suspensionEndsAt || null,
  };
}

export async function verifyFirebaseToken(req, res, next) {
  try {
    req.firebaseUser = await decodeFirebaseUser(req);
    next();
  } catch (error) {
    next(error);
  }
}

export function createAuthenticate(decodeUser = decodeFirebaseUser) {
  return async (req, res, next) => {
    try {
      const firebaseUser = await decodeUser(req);

      const profile = await store.users().getById(firebaseUser.uid);
      if (!profile) {
        throw new AppError('Profil akun tidak ditemukan', 403);
      }

      req.firebaseUser = firebaseUser;
      attachProfile(req, profile);
      next();
    } catch (error) {
      next(error);
    }
  };
}

export function createOptionalAuth(decodeUser = decodeFirebaseUser) {
  return async (req, res, next) => {
    if (!req.headers.authorization?.startsWith('Bearer ')) return next();

    try {
      const firebaseUser = await decodeUser(req);

      const profile = await store.users().getById(firebaseUser.uid);
      if (profile) {
        req.firebaseUser = firebaseUser;
        attachProfile(req, profile);
      }
      next();
    } catch (error) {
      if (error.status === 401) return next();
      next(error);
    }
  };
}

export const authenticate = createAuthenticate();
export const optionalAuth = createOptionalAuth();

export function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ error: 'Belum terautentikasi' });
    }
    if (!roles.includes(req.user.role)) {
      return res.status(403).json({ error: `Akses ditolak. Role yang diizinkan: ${roles.join(', ')}` });
    }
    next();
  };
}

export async function requireActive(req, res, next) {
  if (!req.user) {
    return res.status(401).json({ error: 'Belum terautentikasi' });
  }
  if (req.user.role === 'admin' || req.user.status !== 'suspended') return next();

  const suspensionEndsAt = Date.parse(req.user.suspensionEndsAt || '');
  if (Number.isFinite(suspensionEndsAt) && suspensionEndsAt <= Date.now()) {
    try {
      await store.users().update(req.user.id, {
        status: 'active',
        suspensionEndsAt: null,
      });
      req.user.status = 'active';
      req.user.suspensionEndsAt = null;
      return next();
    } catch (error) {
      return next(error);
    }
  }

  return res.status(403).json({
    error: 'Akun sedang disuspend dan tidak dapat melakukan aktivitas baru',
    code: 'ACCOUNT_SUSPENDED',
    suspensionEndsAt: req.user.suspensionEndsAt || null,
  });
}
