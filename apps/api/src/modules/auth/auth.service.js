import { getFirebaseAuth } from '../../lib/firebase.js';
import { store } from '../../lib/store.js';
import { AppError } from '../../middleware/error.js';

function withoutPrivateFields(user) {
  const { password, moderationHistory, ...safe } = user;
  return safe;
}

export async function register(firebaseUser, data) {
  if (!['buyer', 'merchant'].includes(data.role)) {
    throw new AppError('Pendaftaran publik hanya mendukung role buyer dan merchant', 400);
  }

  if (!firebaseUser.email) {
    throw new AppError('Akun Firebase tidak memiliki email', 400);
  }

  const email = firebaseUser.email.toLowerCase();
  const existing = await store.users().getById(firebaseUser.uid);

  if (existing && existing.role !== data.role) {
    throw new AppError('Profil akun sudah terdaftar dengan role berbeda', 409);
  }

  const existingEmail = await store.users().findOne(
    (user) => user.email?.toLowerCase() === email && user.id !== firebaseUser.uid
  );
  if (existingEmail) {
    throw new AppError('Email sudah terdaftar', 409);
  }

  const user = existing || await store.users().create({
    id: firebaseUser.uid,
    name: data.name,
    email,
    role: data.role,
    status: 'active',
  });

  try {
    if (data.role === 'merchant' && !(await store.merchants().getById(firebaseUser.uid))) {
      await store.merchants().create({
        id: firebaseUser.uid,
        userId: firebaseUser.uid,
        businessName: data.businessName,
        city: data.city,
        category: data.category || 'Umum',
        description: '',
        verified: false,
      });
    }
  } catch (error) {
    if (!existing) await store.users().remove(firebaseUser.uid);
    throw error;
  }

  return { user: withoutPrivateFields(user) };
}

export async function logout(firebaseUser) {
  await getFirebaseAuth().revokeRefreshTokens(firebaseUser.uid);
  return { success: true };
}

export async function getMe(userId) {
  const user = await store.users().getById(userId);
  if (!user) throw new AppError('Profil akun tidak ditemukan', 404);

  let merchant = null;
  if (user.role === 'merchant') {
    merchant = await store.merchants().getById(userId);
  }

  return { user: withoutPrivateFields(user), merchant };
}
