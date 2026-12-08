import { store } from '../../lib/store.js';
import { AppError } from '../../middleware/error.js';

function toMerchantSummary(merchant) {
  if (!merchant) return null;
  return {
    id: merchant.id,
    businessName: merchant.businessName,
    city: merchant.city,
    category: merchant.category,
  };
}

function enrichCollaboration(collab, merchantMap) {
  return {
    ...collab,
    initiator: toMerchantSummary(merchantMap[collab.initiatorId]),
    partners: (collab.partnerIds || [])
      .map((pid) => toMerchantSummary(merchantMap[pid]))
      .filter(Boolean),
  };
}

export async function listCollaborations(query = {}, user = null) {
  const [items, merchants] = await Promise.all([
    store.collaborations().getAll(),
    store.merchants().getAll(),
  ]);
  const merchantMap = Object.fromEntries(merchants.map((m) => [m.id, m]));

  let filtered = items;
  if (query.scope === 'mine' && user) {
    filtered = filtered.filter(
      (c) => c.initiatorId === user.id || c.partnerIds?.includes(user.id)
    );
  }
  if (query.type) {
    filtered = filtered.filter((c) => c.type === query.type);
  }
  if (query.status) {
    filtered = filtered.filter((c) => c.status === query.status);
  }

  filtered.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  return filtered.map((c) => enrichCollaboration(c, merchantMap));
}

export async function getCollaboration(id) {
  const [item, merchants] = await Promise.all([
    store.collaborations().getById(id),
    store.merchants().getAll(),
  ]);
  if (!item) throw new AppError('Kolaborasi tidak ditemukan', 404);
  const merchantMap = Object.fromEntries(merchants.map((m) => [m.id, m]));
  return enrichCollaboration(item, merchantMap);
}

export async function listPotentialPartners(excludeMerchantId) {
  const merchants = await store.merchants().getAll();
  return merchants
    .filter((m) => m.id !== excludeMerchantId)
    .map((m) => ({
      id: m.id,
      businessName: m.businessName,
      city: m.city,
      category: m.category,
      verified: Boolean(m.verified),
    }));
}

export async function createCollaboration(user, data) {
  const initiator = await store.merchants().getById(user.id);
  if (!initiator) {
    throw new AppError('Profil merchant tidak ditemukan', 404);
  }

  const uniquePartnerIds = Array.from(new Set(data.partnerIds || [])).filter(
    (pid) => pid && pid !== user.id
  );

  const merchants = await store.merchants().getAll();
  const merchantMap = Object.fromEntries(merchants.map((m) => [m.id, m]));

  for (const pid of uniquePartnerIds) {
    if (!merchantMap[pid]) {
      throw new AppError('Salah satu UMKM partner tidak ditemukan', 400);
    }
  }

  const created = await store.collaborations().create({
    title: data.title,
    description: data.description,
    type: data.type,
    targetNote: data.targetNote || '',
    initiatorId: user.id,
    partnerIds: uniquePartnerIds,
    status: 'proposed',
  });

  return enrichCollaboration(created, merchantMap);
}

export async function updateCollaborationStatus(id, user, status) {
  const collab = await store.collaborations().getById(id);
  if (!collab) throw new AppError('Kolaborasi tidak ditemukan', 404);

  const isAllowed =
    user.role === 'curator' ||
    collab.initiatorId === user.id ||
    Boolean(collab.partnerIds?.includes(user.id));

  if (!isAllowed) {
    throw new AppError('Anda tidak memiliki akses untuk mengubah status kolaborasi ini', 403);
  }

  const updated = await store.collaborations().update(id, { status });
  const merchants = await store.merchants().getAll();
  const merchantMap = Object.fromEntries(merchants.map((m) => [m.id, m]));
  return enrichCollaboration(updated, merchantMap);
}
