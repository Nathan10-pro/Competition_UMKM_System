import { nanoid } from 'nanoid';
import { store } from '../../lib/store.js';
import { AppError } from '../../middleware/error.js';

function publicUser(user, merchantMap) {
  const { moderationHistory = [], ...profile } = user;
  delete profile.password;
  return {
    ...profile,
    status: user.status || 'active',
    warningCount: moderationHistory.filter((item) => item.type === 'warning').length,
    recentModeration: moderationHistory.slice(-5).reverse(),
    ...(user.role === 'merchant' ? { merchant: merchantMap[user.id] || null } : {}),
  };
}

export async function listUsers() {
  const [users, merchants] = await Promise.all([
    store.users().getAll(),
    store.merchants().getAll(),
  ]);
  const merchantMap = Object.fromEntries(merchants.map((merchant) => [merchant.id, merchant]));
  return users.map((user) => publicUser(user, merchantMap));
}

async function applyModerationAction(actorId, userId, type, reason) {
  const user = await store.users().getById(userId);
  if (!user) throw new AppError('Pengguna tidak ditemukan', 404);
  if (!['buyer', 'merchant'].includes(user.role)) {
    throw new AppError('Admin hanya dapat memberi sanksi kepada buyer atau seller', 400);
  }

  const now = new Date();
  const action = {
    id: `moderation_${nanoid(12)}`,
    type,
    reason,
    actorId,
    createdAt: now.toISOString(),
    ...(type === 'suspension'
      ? { endsAt: new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000).toISOString() }
      : {}),
  };
  const moderationHistory = [...(user.moderationHistory || []), action];
  const patch =
    type === 'suspension'
      ? { status: 'suspended', suspensionEndsAt: action.endsAt, moderationHistory }
      : { moderationHistory };

  return store.users().update(userId, patch);
}

export function warnUser(actorId, userId, reason) {
  return applyModerationAction(actorId, userId, 'warning', reason);
}

export function suspendUser(actorId, userId, reason) {
  return applyModerationAction(actorId, userId, 'suspension', reason);
}

export async function reactivateUser(actorId, userId, reason) {
  const user = await store.users().getById(userId);
  if (!user) throw new AppError('Pengguna tidak ditemukan', 404);
  if (!['buyer', 'merchant'].includes(user.role)) {
    throw new AppError('Admin hanya dapat mengaktifkan kembali buyer atau seller', 400);
  }
  if (user.status !== 'suspended') return user;

  const action = {
    id: `moderation_${nanoid(12)}`,
    type: 'reactivation',
    reason,
    actorId,
    createdAt: new Date().toISOString(),
  };
  return store.users().update(userId, {
    status: 'active',
    suspensionEndsAt: null,
    moderationHistory: [...(user.moderationHistory || []), action],
  });
}
