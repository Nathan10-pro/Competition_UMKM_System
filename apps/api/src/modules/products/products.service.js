import { store } from '../../lib/store.js';
import { AppError } from '../../middleware/error.js';
import { normalizeSector } from '../cashflow/cashflow.service.js';

function toPublicProduct(product, merchant, includePrivateHpp = false) {
  const { hpp, hppCost, costPrice, ownerEmail, ownerPhone, reservedStock, ...safeFields } = product;
  const heldStock = Number(reservedStock || 0);

  const base = {
    ...safeFields,
    stock: includePrivateHpp
      ? Number(product.stock || 0)
      : Math.max(0, Number(product.stock || 0) - heldStock),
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
    base.reservedStock = heldStock;
  }

  return base;
}

export async function listPublicProducts(query, viewer = null) {
  let products = await store.products().getAll();

  if (viewer?.role === 'merchant') {
    products = products.filter((product) => product.merchantId === viewer.id);
  }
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

  const merchantUsers = await store.users().find((user) => user.role === 'merchant');
  const merchantUserMap = Object.fromEntries(merchantUsers.map((user) => [user.id, user]));

  return products
    .map((p) => {
      const ownerStatus = merchantUserMap[p.merchantId]?.status || 'active';
      const purchasable = ownerStatus !== 'suspended';
      return {
        ...toPublicProduct(p, merchantMap[p.merchantId], canSeeOwnHpp),
        purchasable,
      };
    })
    .slice(0, query.limit);
}

export const listProducts = listPublicProducts;

export async function getProduct(id, viewer = null) {
  const product = await store.products().getById(id);
  if (!product) throw new AppError('Produk tidak ditemukan', 404);

  const merchant = await store.merchants().getById(product.merchantId);
  if (viewer?.role === 'merchant' && viewer.id !== product.merchantId) {
    throw new AppError('Penjual hanya dapat melihat katalog tokonya sendiri', 403);
  }
  const canSeeOwnHpp = Boolean(viewer) && viewer.role === 'merchant' && viewer.id === product.merchantId;
  const owner = await store.users().getById(product.merchantId);
  return {
    ...toPublicProduct(product, merchant, canSeeOwnHpp),
    purchasable: (owner?.status || 'active') !== 'suspended',
  };
}

export async function createProduct(merchantId, data) {
  const user = await store.users().getById(merchantId);
  if (user?.status === 'suspended') {
    throw new AppError('Akun penjual sedang disuspend; produk baru tidak dapat dibuat', 403);
  }
  const merchant = await store.merchants().getById(merchantId);
  if (!merchant) throw new AppError('Profil merchant tidak ditemukan', 404);

  return store.products().create({
    ...data,
    merchantId,
    reservedStock: 0,
  });
}

export async function updateProduct(id, merchantId, data) {
  const snapshot = await store.products().getByIdWithVersion(id);
  const product = snapshot?.data;
  if (!product) throw new AppError('Produk tidak ditemukan', 404);
  if (product.merchantId !== merchantId) {
    throw new AppError('Anda tidak memiliki akses ke produk ini', 403);
  }
  if (
    Number.isSafeInteger(data.stock) &&
    data.stock < Number(product.reservedStock || 0)
  ) {
    throw new AppError('Stok tidak dapat lebih rendah dari stok yang sedang direservasi', 409);
  }

  return store.updateProductIfUnchanged({
    id,
    patch: data,
    expectedUpdateTime: snapshot.updateTime,
    expectedReservedStock: Number(product.reservedStock || 0),
  });
}

export async function deleteProduct(id, merchantId) {
  const snapshot = await store.products().getByIdWithVersion(id);
  const product = snapshot?.data;
  if (!product) throw new AppError('Produk tidak ditemukan', 404);
  if (product.merchantId !== merchantId) {
    throw new AppError('Anda tidak memiliki akses ke produk ini', 403);
  }
  const reservedStock = Number(product.reservedStock || 0);
  if (reservedStock > 0) {
    throw new AppError('Produk tidak dapat dihapus selama ada pesanan menunggu pembayaran', 409);
  }

  await store.deleteUnreservedProduct({
    id,
    expectedUpdateTime: snapshot.updateTime,
    expectedReservedStock: reservedStock,
  });
  return { success: true };
}

export async function adjustStock(id, merchantId, delta) {
  if (!Number.isSafeInteger(delta)) {
    throw new AppError('Perubahan stok harus berupa bilangan bulat dalam rentang aman', 400);
  }

  const snapshot = await store.products().getByIdWithVersion(id);
  const product = snapshot?.data;
  if (!product) throw new AppError('Produk tidak ditemukan', 404);
  if (product.merchantId !== merchantId) {
    throw new AppError('Anda tidak memiliki akses ke produk ini', 403);
  }

  const stock = Number(product.stock ?? 0);
  const reservedStock = Number(product.reservedStock ?? 0);
  if (
    !Number.isSafeInteger(stock) ||
    stock < 0 ||
    !Number.isSafeInteger(reservedStock) ||
    reservedStock < 0 ||
    reservedStock > stock
  ) {
    throw new AppError('Data stok produk tidak valid', 409);
  }

  const newStock = Math.max(reservedStock, stock + delta);
  if (!Number.isSafeInteger(newStock)) {
    throw new AppError('Jumlah stok hasil perubahan di luar rentang aman', 400);
  }

  return store.updateProductIfUnchanged({
    id,
    patch: { stock: newStock },
    expectedUpdateTime: snapshot.updateTime,
    expectedReservedStock: reservedStock,
  });
}
