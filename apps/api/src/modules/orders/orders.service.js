import { nanoid } from 'nanoid';
import { store } from '../../lib/store.js';
import { AppError } from '../../middleware/error.js';

export async function createPosOrder(merchantId, data) {
  const merchant = await store.merchants().getById(merchantId);
  if (!merchant) throw new AppError('Profil merchant tidak ditemukan', 404);

  const uniqueItems = new Map();
  for (const item of data.items) {
    uniqueItems.set(item.productId, (uniqueItems.get(item.productId) || 0) + item.quantity);
  }

  const products = [];
  for (const [productId, quantity] of uniqueItems) {
    const snapshot = await store.products().getByIdWithVersion(productId);
    if (!snapshot) throw new AppError(`Produk ${productId} tidak ditemukan`, 404);
    const { data: product } = snapshot;
    if (product.merchantId !== merchantId) {
      throw new AppError('Kasir hanya dapat menjual produk milik usaha Anda', 403);
    }
    const availableStock = Number(product.stock || 0) - Number(product.reservedStock || 0);
    if (!Number.isSafeInteger(availableStock) || availableStock < quantity) {
      throw new AppError(`Stok ${product.name} tidak cukup (tersedia: ${Math.max(0, availableStock)})`, 400);
    }
    if (!Number.isSafeInteger(product.price) || product.price < 0) {
      throw new AppError(`Harga produk ${product.name} tidak valid`, 400);
    }
    products.push({ product, quantity, updateTime: snapshot.updateTime });
  }

  const now = new Date().toISOString();
  const orderId = `pos_${nanoid(12)}`;
  const items = products.map(({ product, quantity }) => ({
    productId: product.id,
    name: product.name,
    price: product.price,
    hpp: Number(product.hpp ?? product.hppCost ?? 0),
    category: String(product.category || '').trim() || 'Lainnya',
    quantity,
    subtotal: product.price * quantity,
    merchantId,
  }));
  const total = items.reduce((sum, item) => sum + item.subtotal, 0);
  if (!Number.isSafeInteger(total)) throw new AppError('Total transaksi terlalu besar', 400);

  const order = {
    id: orderId,
    buyerId: null,
    merchantId,
    merchantIds: [merchantId],
    items,
    total,
    status: 'completed',
    source: 'pos',
    channel: 'pos',
    paymentMethod: data.paymentMethod,
    paymentStatus: 'paid',
    paidAt: now,
    cashierId: merchantId,
    customerName: data.customerName,
    customerPhone: data.customerPhone,
    note: data.note,
    createdAt: now,
    updatedAt: now,
  };
  const stockUpdates = products.map(({ product, quantity, updateTime }) => ({
    id: product.id,
    expectedStock: product.stock,
    expectedUpdateTime: updateTime,
    stock: product.stock - quantity,
    updatedAt: now,
  }));
  const cashflows = items.map((item) => {
    const cashflow = {
      id: `pos_cf_${nanoid(12)}`,
      merchantId,
      type: 'income',
      category: 'penjualan_pos',
      amount: item.subtotal,
      hppTotal: item.hpp * item.quantity,
      channel: 'pos',
      voided: false,
      description: `POS #${orderId} - ${item.name} x${item.quantity}`,
      orderId,
      productId: item.productId,
      paymentMethod: data.paymentMethod,
      createdAt: now,
      updatedAt: now,
    };
    return { collection: 'cashflows', data: cashflow };
  });

  return store.completePosSale({
    stockUpdates,
    order: { collection: 'orders', data: order },
    cashflows,
  });
}

export async function createOrder(buyerId, data) {
  await expirePendingOrders();
  const quantities = new Map();
  for (const item of data.items) {
    quantities.set(item.productId, (quantities.get(item.productId) || 0) + item.quantity);
  }

  const items = [];
  const snapshots = [];
  const merchantIds = new Set();

  for (const [productId, quantity] of quantities) {
    const snapshot = await store.products().getByIdWithVersion(productId);
    const product = snapshot?.data;
    if (!product) throw new AppError(`Produk ${productId} tidak ditemukan`, 404);
    const owner = await store.users().getById(product.merchantId);
    if (owner?.status === 'suspended') {
      throw new AppError(`Toko ${product.name} sedang tidak menerima pesanan`, 400);
    }
    const availableStock = Number(product.stock || 0) - Number(product.reservedStock || 0);
    if (!Number.isSafeInteger(availableStock) || availableStock < quantity) {
      throw new AppError(`Stok ${product.name} tidak cukup (tersedia: ${Math.max(0, availableStock)})`, 400);
    }

    if (!Number.isSafeInteger(product.price) || product.price < 0) {
      throw new AppError(`Harga produk ${product.name} tidak valid`, 400);
    }
    const subtotal = product.price * quantity;
    if (!Number.isSafeInteger(subtotal)) throw new AppError('Total transaksi terlalu besar', 400);
    items.push({
      productId: product.id,
      name: product.name,
      price: product.price,
      hpp: Number(product.hpp ?? product.hppCost ?? 0),
      category: String(product.category || '').trim() || 'Lainnya',
      quantity,
      subtotal,
      merchantId: product.merchantId,
    });
    merchantIds.add(product.merchantId);
    snapshots.push({ product, quantity, updateTime: snapshot.updateTime });
  }

  const primaryMerchantId = items[0].merchantId;
  if (merchantIds.size !== 1) {
    throw new AppError('Checkout harus berisi produk dari satu penjual; keranjang akan dibuat menjadi pesanan terpisah.', 400);
  }
  const merchant = await store.merchants().getById(primaryMerchantId);
  const paymentProfile = merchant?.paymentProfile;
  if (
    !paymentProfile?.bankName ||
    !paymentProfile?.accountName ||
    !paymentProfile?.accountNumber ||
    !paymentProfile?.whatsappNumber
  ) {
    throw new AppError('Penjual belum mengatur rekening dan kontak WhatsApp untuk menerima pembayaran.', 409);
  }
  const total = items.reduce((sum, item) => sum + item.subtotal, 0);
  if (!Number.isSafeInteger(total)) throw new AppError('Total transaksi terlalu besar', 400);
  const now = new Date();
  const nowIso = now.toISOString();
  const expiresAtEpochMs = now.getTime() + 24 * 60 * 60 * 1000;
  const expiresAt = new Date(expiresAtEpochMs).toISOString();
  const id = `ord_${nanoid(12)}`;
  const order = {
    id,
    buyerId,
    merchantId: primaryMerchantId,
    merchantIds: Array.from(merchantIds),
    items,
    total,
    status: 'pending',
    source: 'online',
    paymentMethod: 'transfer',
    paymentStatus: 'pending',
    paymentDetails: {
      businessName: merchant.businessName,
      bankName: paymentProfile.bankName,
      accountName: paymentProfile.accountName,
      accountNumber: paymentProfile.accountNumber,
      whatsappNumber: paymentProfile.whatsappNumber,
    },
    channel: 'marketplace',
    note: data.note || '',
    customerName: data.customerName || '',
    customerPhone: data.customerPhone || '',
    stockRestored: false,
    cashflowReversed: false,
    reservedAt: nowIso,
    expiresAt,
    expiresAtEpochMs,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  const reservations = snapshots.map(({ product, quantity, updateTime }) => ({
    id: product.id,
    quantity,
    expectedStock: product.stock,
    expectedReservedStock: product.reservedStock || 0,
    expectedUpdateTime: updateTime,
    updatedAt: nowIso,
  }));

  return store.reserveMarketplaceOrder({
    reservations,
    order: { collection: 'orders', data: order },
  });
}

export async function listOrders({ buyerId, merchantId, status }) {
  await expirePendingOrders();
  let orders = await store.orders().getAll();

  if (buyerId) orders = orders.filter((o) => o.buyerId === buyerId);
  if (merchantId) {
    orders = orders.filter((o) => o.merchantId === merchantId || orderHasMerchant(o, merchantId));
  }
  if (status) orders = orders.filter((o) => o.status === status);

  // Sort terbaru
  orders.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  return orders;
}

function orderHasMerchant(order, merchantId) {
  return Boolean(order.merchantIds?.includes(merchantId));
}

export async function getOrder(id, user) {
  await expirePendingOrders();
  const order = await store.orders().getById(id);
  if (!order) throw new AppError('Pesanan tidak ditemukan', 404);

  // Akses: buyer pemilik, merchant terkait, atau admin
  const isBuyer = order.buyerId === user.id;
  const isMerchant =
    order.merchantId === user.id || orderHasMerchant(order, user.id);
  const isAdmin = user.role === 'admin';

  if (!isBuyer && !isMerchant && !isAdmin) {
    throw new AppError('Akses ditolak', 403);
  }

  return order;
}

export async function updateStatus(id, actorOrMerchantId, status, reason = '') {
  const actor =
    typeof actorOrMerchantId === 'string'
      ? { id: actorOrMerchantId, role: 'merchant' }
      : { id: actorOrMerchantId?.id, role: actorOrMerchantId?.role };

  const order = await store.orders().getById(id);
  if (!order) throw new AppError('Pesanan tidak ditemukan', 404);

  const isMerchant =
    actor.role === 'merchant' &&
    (order.merchantId === actor.id || orderHasMerchant(order, actor.id));
  const isAdmin = actor.role === 'admin';
  const isBuyer = actor.role === 'buyer' && order.buyerId === actor.id;

  if (!isMerchant && !isBuyer && !isAdmin) {
    throw new AppError('Anda tidak memiliki akses ke pesanan ini', 403);
  }

  if (order.source === 'pos' || order.channel === 'pos') {
    throw new AppError('Status transaksi Kasir Mini sudah final', 409);
  }

  if (isBuyer && status === 'cancelled') {
    if (order.status !== 'pending' || order.paymentStatus !== 'pending') {
      throw new AppError('Pembeli hanya dapat membatalkan pesanan sebelum pembayaran diverifikasi', 403);
    }
    return releaseOrderReservation(order, 'cancelled', reason || 'Dibatalkan oleh pembeli');
  }
  if (isBuyer || (isMerchant && status === 'cancelled')) {
    throw new AppError('Aksi ini tidak diizinkan untuk role Anda', 403);
  }
  if (!isMerchant && !isAdmin) throw new AppError('Akses ditolak', 403);
  if (order.status === 'cancelled' || order.status === 'expired') {
    throw new AppError('Pesanan yang sudah berakhir tidak dapat diubah', 400);
  }
  if (order.paymentStatus !== 'paid') {
    throw new AppError('Pesanan hanya dapat diproses setelah pembayaran dikonfirmasi penjual', 409);
  }

  const nextStatus = {
    pending: 'confirmed',
    confirmed: 'processing',
    processing: 'shipped',
    shipped: 'completed',
  };
  if (nextStatus[order.status] !== status) {
    throw new AppError('Perubahan status pesanan tidak valid', 400);
  }
  return store.orders().update(id, { status });
}

export async function confirmMarketplacePayment(merchantId, orderId) {
  const orderSnapshot = await store.orders().getByIdWithVersion(orderId);
  const order = orderSnapshot?.data;
  if (!order) throw new AppError('Pesanan tidak ditemukan', 404);
  if (
    order.source !== 'online' ||
    order.merchantId !== merchantId ||
    order.merchantIds?.some((id) => id !== merchantId)
  ) {
    throw new AppError('Penjual hanya dapat mengonfirmasi pesanan tokonya sendiri', 403);
  }
  if (
    order.paymentStatus !== 'pending' ||
    order.status !== 'pending'
  ) {
    throw new AppError('Pesanan tidak menunggu konfirmasi pembayaran', 409);
  }
  if (!order.expiresAt || Date.parse(order.expiresAt) <= Date.now()) {
    throw new AppError('Batas waktu pembayaran pesanan telah berakhir', 409);
  }

  const quantities = new Map();
  for (const item of order.items || []) {
    quantities.set(item.productId, (quantities.get(item.productId) || 0) + item.quantity);
  }
  const stockUpdates = [];
  for (const [productId, quantity] of quantities) {
    const snapshot = await store.products().getByIdWithVersion(productId);
    if (!snapshot) throw new AppError('Produk pada pesanan tidak ditemukan', 409);
    const product = snapshot.data;
    if ((product.reservedStock || 0) < quantity || product.stock < quantity) {
      throw new AppError('Reservasi stok untuk pesanan tidak lagi valid', 409);
    }
    stockUpdates.push({
      id: product.id,
      quantity,
      expectedStock: product.stock,
      expectedReservedStock: product.reservedStock || 0,
      expectedUpdateTime: snapshot.updateTime,
    });
  }

  const now = new Date().toISOString();
  const cashflows = (order.items || []).map((item) => {
    const data = {
      id: `ord_cf_${nanoid(12)}`,
      merchantId: item.merchantId,
      type: 'income',
      category: 'penjualan_online',
      amount: item.subtotal,
      hppTotal: Number(item.hpp || 0) * item.quantity,
      channel: 'marketplace',
      voided: false,
      description: `Pesanan #${orderId} - ${item.name} x${item.quantity}`,
      orderId,
      productId: item.productId,
      paymentMethod: 'transfer',
      createdAt: now,
      updatedAt: now,
    };
    return { collection: 'cashflows', data };
  });
  const updated = {
    paymentStatus: 'paid',
    paymentMethod: 'transfer',
    paidAt: now,
    paymentConfirmedBy: merchantId,
    updatedAt: now,
  };
  return store.settleMarketplaceOrder({
    order: {
      id: orderId,
      expectedUpdateTime: orderSnapshot.updateTime,
      data: updated,
    },
    stockUpdates,
    cashflows,
  });
}

export async function expirePendingOrders() {
  const now = Date.now();
  const expired = await store.orders().find(
    (order) =>
      order.source === 'online' &&
      order.paymentStatus === 'pending' &&
      Date.parse(order.expiresAt || '') > 0 &&
      Date.parse(order.expiresAt) <= now
  );
  for (const order of expired) {
    await releaseOrderReservation(order, 'expired', 'Batas waktu pembayaran 24 jam berakhir');
  }
  return expired.length;
}

async function releaseOrderReservation(order, status, reason) {
  const snapshot = await store.orders().getByIdWithVersion(order.id);
  if (!snapshot || snapshot.data.paymentStatus !== 'pending') {
    throw new AppError('Status pesanan berubah. Muat ulang lalu coba lagi.', 409);
  }
  const now = new Date().toISOString();
  const data = {
    status,
    paymentStatus: status === 'expired' ? 'expired' : 'cancelled',
    stockRestored: true,
    cancelledAt: status === 'cancelled' ? now : null,
    cancelReason: reason,
    expiredAt: status === 'expired' ? now : null,
    updatedAt: now,
  };
  if (!snapshot.data.reservedAt) {
    return store.settleMarketplaceOrder({
      order: { id: order.id, expectedUpdateTime: snapshot.updateTime, data },
      stockUpdates: [],
      cashflows: [],
    });
  }

  const quantities = new Map();
  for (const item of snapshot.data.items || []) {
    quantities.set(item.productId, (quantities.get(item.productId) || 0) + item.quantity);
  }
  const reservations = [];
  for (const [productId, quantity] of quantities) {
    const productSnapshot = await store.products().getByIdWithVersion(productId);
    if (!productSnapshot) throw new AppError('Produk pada reservasi tidak ditemukan', 409);
    reservations.push({
      id: productId,
      quantity,
      expectedReservedStock: productSnapshot.data.reservedStock || 0,
      expectedUpdateTime: productSnapshot.updateTime,
    });
  }
  return store.releaseMarketplaceReservation({
    order: { id: order.id, expectedUpdateTime: snapshot.updateTime, data },
    reservations,
  });
}
