import { store } from '../../lib/store.js';
import { AppError } from '../../middleware/error.js';

const PAYMENT_LABELS = {
  cash: 'Tunai',
  qris: 'QRIS',
  transfer: 'Transfer',
};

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
      hpp: Number(product.hpp ?? product.hppCost ?? 0),
      quantity: item.quantity,
      subtotal,
      merchantId: product.merchantId,
    });
    total += subtotal;
    merchantIds.add(product.merchantId);
  }

  // Untuk MVP: satu order bisa multi-merchant, tapi kita catat primaryMerchant
  const primaryMerchantId = items[0].merchantId;
  const paymentMethod = data.paymentMethod || 'cash';
  const channel = data.channel || 'marketplace';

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
    paymentMethod,
    channel,
    note: data.note || '',
    customerName: data.customerName || '',
    customerPhone: data.customerPhone || '',
    stockRestored: false,
    cashflowReversed: false,
  });

  // Catat cashflow masuk untuk setiap merchant
  const payLabel = PAYMENT_LABELS[paymentMethod] || 'Tunai';
  for (const item of items) {
    await store.cashflows().create({
      merchantId: item.merchantId,
      type: 'income',
      category: 'penjualan',
      amount: item.subtotal,
      hppTotal: Number(item.hpp || 0) * Number(item.quantity || 1),
      paymentMethod,
      channel,
      voided: false,
      description: `Penjualan (${payLabel}): ${item.name} x${item.quantity}`,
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
      (o) => o.merchantId === merchantId || orderHasMerchant(o, merchantId)
    );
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
  const order = await store.orders().getById(id);
  if (!order) throw new AppError('Pesanan tidak ditemukan', 404);

  // Akses: buyer pemilik, merchant terkait, atau curator
  const isBuyer = order.buyerId === user.id;
  const isMerchant =
    order.merchantId === user.id || orderHasMerchant(order, user.id);
  const isCurator = user.role === 'curator';

  if (!isBuyer && !isMerchant && !isCurator) {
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
  const isBuyer = actor.role === 'buyer' && order.buyerId === actor.id;

  if (!isMerchant && !isBuyer) {
    throw new AppError('Anda tidak memiliki akses ke pesanan ini', 403);
  }

  if (isBuyer && !isMerchant) {
    if (status !== 'cancelled' || order.status !== 'pending') {
      throw new AppError('Pembeli hanya dapat membatalkan pesanan berstatus pending', 403);
    }
  }

  if (order.status === 'cancelled') {
    if (status === 'cancelled') {
      return order;
    }
    throw new AppError('Pesanan yang sudah dibatalkan tidak dapat diubah statusnya lagi', 400);
  }

  if (status === 'cancelled') {
    const nowIso = new Date().toISOString();

    if (!order.stockRestored) {
      for (const item of order.items || []) {
        const product = await store.products().getById(item.productId);
        if (product) {
          await store.products().update(item.productId, {
            stock: Number(product.stock || 0) + Number(item.quantity || 0),
          });
        }
      }
    }

    if (!order.cashflowReversed) {
      const relatedCashflows = await store
        .cashflows()
        .find((c) => c.orderId === order.id && c.type === 'income' && !c.voided);
      for (const cf of relatedCashflows) {
        await store.cashflows().update(cf.id, {
          voided: true,
          voidedAt: nowIso,
          voidReason: reason || 'Pesanan dibatalkan',
        });
      }
    }

    return store.orders().update(id, {
      status: 'cancelled',
      cancelledAt: nowIso,
      cancelReason: reason || '',
      stockRestored: true,
      cashflowReversed: true,
    });
  }

  return store.orders().update(id, { status });
}
