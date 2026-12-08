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
    if (!Number.isSafeInteger(product.stock) || product.stock < quantity) {
      throw new AppError(`Stok ${product.name} tidak cukup (tersedia: ${product.stock || 0})`, 400);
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
  // Ambil produk & validasi stok
  const items = [];
  let total = 0;
  const merchantIds = new Set();

  for (const item of data.items) {
    const product = await store.products().getById(item.productId);
    if (!product) throw new AppError(`Produk ${item.productId} tidak ditemukan`, 404);
    if (product.stock < item.quantity) {
      throw new AppError(`Stok ${product.name} tidak cukup (tersedia: ${product.stock})`, 400);
    }

    const subtotal = product.price * item.quantity;
    items.push({
      productId: product.id,
      name: product.name,
      price: product.price,
      quantity: item.quantity,
      subtotal,
      merchantId: product.merchantId,
    });
    total += subtotal;
    merchantIds.add(product.merchantId);
  }

  // Untuk MVP: satu order bisa multi-merchant, tapi kita catat primaryMerchant
  const primaryMerchantId = items[0].merchantId;

  const order = await store.orders().create({
    buyerId,
    merchantId: primaryMerchantId,
    merchantIds: Array.from(merchantIds),
    items,
    total,
    status: 'pending',
    source: 'online',
    paymentMethod: null,
    paymentStatus: 'pending',
    note: data.note || '',
    customerName: data.customerName || '',
    customerPhone: data.customerPhone || '',
  });

  return order;
}

export async function listOrders({ buyerId, merchantId, status }) {
  let orders = await store.orders().getAll();

  if (buyerId) orders = orders.filter((o) => o.buyerId === buyerId);
  if (merchantId) {
    orders = orders.filter(
      (o) => o.merchantId === merchantId || o.merchantIds?.includes(merchantId)
    );
  }
  if (status) orders = orders.filter((o) => o.status === status);

  // Sort terbaru
  orders.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  return orders;
}

export async function getOrder(id, user) {
  const order = await store.orders().getById(id);
  if (!order) throw new AppError('Pesanan tidak ditemukan', 404);

  // Akses: buyer pemilik, merchant terkait, atau curator
  const isBuyer = order.buyerId === user.id;
  const isMerchant =
    order.merchantId === user.id || order.merchantIds?.includes(user.id);
  const isCurator = user.role === 'curator';

  if (!isBuyer && !isMerchant && !isCurator) {
    throw new AppError('Akses ditolak', 403);
  }

  return order;
}

export async function updateStatus(id, merchantId, status) {
  const order = await store.orders().getById(id);
  if (!order) throw new AppError('Pesanan tidak ditemukan', 404);

  if (order.merchantId !== merchantId && !order.merchantIds?.includes(merchantId)) {
    throw new AppError('Anda tidak memiliki akses ke pesanan ini', 403);
  }

  if (order.source === 'pos') {
    throw new AppError('Status transaksi Kasir Mini sudah final', 409);
  }

  return store.orders().update(id, { status });
}
