import { store } from '../../lib/store.js';
import { AppError } from '../../middleware/error.js';
import { normalizeSector } from '../cashflow/cashflow.service.js';

function toPublicProduct(product, merchant, includePrivateHpp = false) {
  const { hpp, hppCost, costPrice, ownerEmail, ownerPhone, ...safeFields } = product;

  const base = {
    ...safeFields,
    minStockAlert: product.minStockAlert ?? 5,
    merchant: merchant
      ? {
          id: merchant.id,
          businessName: merchant.businessName,
          city: merchant.city,
          category: merchant.category || 'Umum',
          description: merchant.description || '',
          verified: Boolean(merchant.verified),
        }
      : null,
  };

  if (includePrivateHpp) {
    base.hpp = hpp ?? hppCost ?? 0;
  }

  return base;
}

export async function listPublicProducts(query, viewer = null) {
  let products = await store.products().getAll();

  if (query.merchantId) {
    products = products.filter((p) => p.merchantId === query.merchantId);
  }
  if (query.category && query.category.toLowerCase() !== 'semua') {
    const targetSector = normalizeSector(query.category);
    products = products.filter(
      (p) =>
        p.category?.toLowerCase() === query.category.toLowerCase() ||
        normalizeSector(p.category) === targetSector
    );
  }
  if (query.q) {
    const q = query.q.toLowerCase();
    products = products.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.description?.toLowerCase().includes(q) ||
        p.category?.toLowerCase().includes(q)
    );
  }

  const merchants = await store.merchants().getAll();
  const merchantMap = Object.fromEntries(merchants.map((m) => [m.id, m]));

  const canSeeOwnHpp =
    Boolean(viewer) &&
    viewer.role === 'merchant' &&
    Boolean(query.merchantId) &&
    query.merchantId === viewer.id;

  return products
    .map((p) => toPublicProduct(p, merchantMap[p.merchantId], canSeeOwnHpp))
    .slice(0, query.limit);
}

export const listProducts = listPublicProducts;

export async function getProduct(id, viewer = null) {
  const product = await store.products().getById(id);
  if (!product) throw new AppError('Produk tidak ditemukan', 404);

  const merchant = await store.merchants().getById(product.merchantId);
  const canSeeOwnHpp = Boolean(viewer) && viewer.role === 'merchant' && viewer.id === product.merchantId;
  return toPublicProduct(product, merchant, canSeeOwnHpp);
}

export async function createProduct(merchantId, data) {
  const merchant = await store.merchants().getById(merchantId);
  if (!merchant) throw new AppError('Profil merchant tidak ditemukan', 404);

  return store.products().create({
    ...data,
    merchantId,
  });
}

export async function updateProduct(id, merchantId, data) {
  const product = await store.products().getById(id);
  if (!product) throw new AppError('Produk tidak ditemukan', 404);
  if (product.merchantId !== merchantId) {
    throw new AppError('Anda tidak memiliki akses ke produk ini', 403);
  }

  return store.products().update(id, data);
}

export async function deleteProduct(id, merchantId) {
  const product = await store.products().getById(id);
  if (!product) throw new AppError('Produk tidak ditemukan', 404);
  if (product.merchantId !== merchantId) {
    throw new AppError('Anda tidak memiliki akses ke produk ini', 403);
  }

  await store.products().remove(id);
  return { success: true };
}

export async function adjustStock(id, merchantId, delta) {
  return store.runTransaction(async (tx) => {
    const product = await tx.get('products', id);
    if (!product) throw new AppError('Produk tidak ditemukan', 404);
    if (product.merchantId !== merchantId) {
      throw new AppError('Anda tidak memiliki akses ke produk ini', 403);
    }

    const newStock = Math.max(0, Number(product.stock || 0) + delta);
    return tx.update('products', id, { stock: newStock });
  });
}
