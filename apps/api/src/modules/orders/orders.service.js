import { store } from '../../lib/store.js';
import { AppError } from '../../middleware/error.js';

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

  // Kurangi stok
  for (const item of items) {
    const product = await store.products().getById(item.productId);
    await store.products().update(item.productId, {
      stock: product.stock - item.quantity,
    });
  }

  const order = await store.orders().create({
    buyerId,
    merchantId: primaryMerchantId,
    merchantIds: Array.from(merchantIds),
    items,
    total,
    status: 'pending',
    note: data.note || '',
    customerName: data.customerName || '',
    customerPhone: data.customerPhone || '',
  });

  // Catat cashflow masuk untuk setiap merchant
  for (const item of items) {
    await store.cashflows().create({
      merchantId: item.merchantId,
      type: 'income',
      category: 'penjualan',
      amount: item.subtotal,
      description: `Penjualan: ${item.name} x${item.quantity}`,
      orderId: order.id,
      productId: item.productId,
    });
  }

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

  return store.orders().update(id, { status });
}
