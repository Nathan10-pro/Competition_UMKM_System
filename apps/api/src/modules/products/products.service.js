import { store } from '../../lib/store.js';
import { AppError } from '../../middleware/error.js';

export async function listProducts(query) {
  let products = await store.products().getAll();

  if (query.merchantId) {
    products = products.filter((p) => p.merchantId === query.merchantId);
  }
  if (query.category) {
    products = products.filter((p) => p.category?.toLowerCase() === query.category.toLowerCase());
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

  // Enrich dengan data merchant
  const merchants = await store.merchants().getAll();
  const merchantMap = Object.fromEntries(merchants.map((m) => [m.id, m]));

  return products
    .map((p) => ({
      ...p,
      merchant: merchantMap[p.merchantId]
        ? {
            id: merchantMap[p.merchantId].id,
            businessName: merchantMap[p.merchantId].businessName,
            city: merchantMap[p.merchantId].city,
          }
        : null,
    }))
    .slice(0, query.limit);
}

export async function getProduct(id) {
  const product = await store.products().getById(id);
  if (!product) throw new AppError('Produk tidak ditemukan', 404);

  const merchant = await store.merchants().getById(product.merchantId);
  return {
    ...product,
    merchant: merchant
      ? { id: merchant.id, businessName: merchant.businessName, city: merchant.city }
      : null,
  };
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
  const product = await store.products().getById(id);
  if (!product) throw new AppError('Produk tidak ditemukan', 404);
  if (product.merchantId !== merchantId) {
    throw new AppError('Anda tidak memiliki akses ke produk ini', 403);
  }

  const newStock = Math.max(0, (product.stock || 0) + delta);
  return store.products().update(id, { stock: newStock });
}
