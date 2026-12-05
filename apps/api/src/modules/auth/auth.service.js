import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { store } from '../../lib/store.js';
import { AppError } from '../../middleware/error.js';

const SALT_ROUNDS = 10;

function signToken(user) {
  return jwt.sign(
    { id: user.id, email: user.email, role: user.role, name: user.name },
    process.env.JWT_SECRET,
    { expiresIn: '7d' }
  );
}

export async function register(data) {
  const existing = await store.users().findOne((u) => u.email === data.email.toLowerCase());
  if (existing) {
    throw new AppError('Email sudah terdaftar', 409);
  }

  const hashed = await bcrypt.hash(data.password, SALT_ROUNDS);

  const user = await store.users().create({
    name: data.name,
    email: data.email.toLowerCase(),
    password: hashed,
    role: data.role,
  });

  // Jika merchant, buat profil usaha
  if (data.role === 'merchant') {
    await store.merchants().create({
      id: user.id, // sama dengan user id
      userId: user.id,
      businessName: data.businessName,
      city: data.city,
      category: data.category || 'Umum',
      description: '',
      verified: false,
    });
  }

  const { password, ...safe } = user;
  const token = signToken(user);
  return { user: safe, token };
}

export async function login(data) {
  const user = await store.users().findOne((u) => u.email === data.email.toLowerCase());
  if (!user) {
    throw new AppError('Email atau password salah', 401);
  }

  const match = await bcrypt.compare(data.password, user.password);
  if (!match) {
    throw new AppError('Email atau password salah', 401);
  }

  const { password, ...safe } = user;
  const token = signToken(user);
  return { user: safe, token };
}

export async function getMe(userId) {
  const user = await store.users().getById(userId);
  if (!user) throw new AppError('User tidak ditemukan', 404);
  const { password, ...safe } = user;

  let merchant = null;
  if (user.role === 'merchant') {
    merchant = await store.merchants().getById(userId);
  }

  return { user: safe, merchant };
}
