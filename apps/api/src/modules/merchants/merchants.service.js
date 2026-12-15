import { store } from '../../lib/store.js';
import { AppError } from '../../middleware/error.js';
import { listPublicProducts } from '../products/products.service.js';
import { normalizeSector } from '../cashflow/cashflow.service.js';

export function toPublicMerchant(merchant, products = []) {
  const stocks = products.map((p) =>
    Math.max(0, Number(p.stock || 0) - Number(p.reservedStock || 0))
  );
  return {
    id: merchant.id,
    businessName: merchant.businessName,
    city: merchant.city,
    category: merchant.category || 'Umum',
    description: merchant.description || '',
    verified: Boolean(merchant.verified),
    createdAt: merchant.createdAt,
    productCount: products.length,
    inStockCount: stocks.filter((s) => s > 0).length,
    totalStock: stocks.reduce((sum, s) => sum + s, 0),
    categories: Array.from(new Set(products.map((p) => p.category).filter(Boolean))),
    sampleImageUrl: products.find((p) => p.imageUrl)?.imageUrl || '',
  };
}

export async function getPaymentProfile(merchantId) {
  const merchant = await store.merchants().getById(merchantId);
  if (!merchant) throw new AppError('Profil merchant tidak ditemukan', 404);
  return merchant.paymentProfile || null;
}

export async function updatePaymentProfile(merchantId, paymentProfile) {
  const merchant = await store.merchants().getById(merchantId);
  if (!merchant) throw new AppError('Profil merchant tidak ditemukan', 404);
  const digits = paymentProfile.whatsappNumber.replace(/\D/g, '');
  const normalized = {
    ...paymentProfile,
    whatsappNumber: digits.startsWith('0') ? `62${digits.slice(1)}` : digits,
  };
  return store.merchants().update(merchantId, { paymentProfile: normalized });
}

export async function listPublicMerchants(query = {}, viewer = null) {
  if (viewer?.role === 'merchant') {
    throw new AppError('Penjual tidak dapat menjelajah katalog penjual lain', 403);
  }

  const [merchants, products] = await Promise.all([
    store.merchants().getAll(),
    store.products().getAll(),
  ]);

  const byMerchant = {};
  for (const p of products) {
    (byMerchant[p.merchantId] ||= []).push(p);
  }

  let filtered = merchants;
  const category = String(query.category || '').trim().toLowerCase();
  const city = String(query.city || '').trim().toLowerCase();
  const q = String(query.q || '').trim().toLowerCase();

  if (category && category !== 'semua') {
    const targetSector = normalizeSector(category);
    filtered = filtered.filter((m) => {
      const own = String(m.category || '').toLowerCase();
      const productCats = (byMerchant[m.id] || []).map((p) => String(p.category || '').toLowerCase());
      return (
        own === category ||
        normalizeSector(m.category) === targetSector ||
        productCats.includes(category) ||
        (byMerchant[m.id] || []).some((p) => normalizeSector(p.category) === targetSector)
      );
    });
  }
  if (city) {
    filtered = filtered.filter((m) => String(m.city || '').toLowerCase().includes(city));
  }
  if (q) {
    filtered = filtered.filter((m) =>
      [m.businessName, m.city, m.category, m.description].some((field) =>
        String(field || '').toLowerCase().includes(q)
      )
    );
  }

  return filtered
    .map((m) => toPublicMerchant(m, byMerchant[m.id] || []))
    .sort(
      (a, b) =>
        Number(b.verified) - Number(a.verified) || b.productCount - a.productCount
    );
}

export async function getPublicMerchantStore(id, viewer = null) {
  if (viewer?.role === 'merchant' && viewer.id !== id) {
    throw new AppError('Penjual hanya dapat melihat etalase tokonya sendiri', 403);
  }
  const merchant = await store.merchants().getById(id);
  if (!merchant) throw new AppError('Toko tidak ditemukan', 404);

  const products = await listPublicProducts({ merchantId: id, limit: 100 }, null);
  const owner = await store.users().getById(id);
  const collaborations = await store
    .collaborations()
    .find((c) => c.status !== 'cancelled' && (c.initiatorId === id || c.partnerIds?.includes(id)));

  return {
    merchant: {
      ...toPublicMerchant(merchant, products),
      purchasable: (owner?.status || 'active') !== 'suspended',
    },
    products,
    collaborations: collaborations.map((c) => ({
      id: c.id,
      title: c.title,
      type: c.type,
      status: c.status,
    })),
  };
}
