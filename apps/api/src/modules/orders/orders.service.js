import { store } from '../../lib/store.js';
import { AppError } from '../../middleware/error.js';

const PAYMENT_LABELS = {
  cash: 'Tunai',
  qris: 'QRIS',
  transfer: 'Transfer',
};

export async function createOrder(buyerId, data) {
  // Gabungkan duplikat productId agar validasi stok & write Firestore tidak ganda
  const mergedItems = [];
  const itemByProductId = new Map();
  for (const raw of data.items) {
    const qty = Number(raw.quantity || 0);
    if (itemByProductId.has(raw.productId)) {
      itemByProductId.get(raw.productId).quantity += qty;
    } else {
      const entry = { productId: raw.productId, quantity: qty };
      itemByProductId.set(raw.productId, entry);
      mergedItems.push(entry);
    }
  }

  const paymentMethod = data.paymentMethod || 'cash';
  const channel = data.channel || 'marketplace';
  const payLabel = PAYMENT_LABELS[paymentMethod] || 'Tunai';

  return store.runTransaction(async (tx) => {
    // Read phase: baca semua produk & validasi stok terlebih dahulu
    const resolvedItems = [];
    let total = 0;
    let hppTotal = 0;
    const merchantIds = new Set();

    for (const item of mergedItems) {
      const product = await tx.get('products', item.productId);
      if (!product) throw new AppError(`Produk ${item.productId} tidak ditemukan`, 404);
      const currentStock = Number(product.stock || 0);
      if (currentStock < item.quantity) {
        throw new AppError(`Stok ${product.name} tidak cukup (tersedia: ${currentStock})`, 400);
      }

      const unitPrice = Number(product.price || 0);
      const unitHpp = Number(product.hpp ?? product.hppCost ?? 0);
      const subtotal = unitPrice * item.quantity;
      const itemHppTotal = unitHpp * item.quantity;

      resolvedItems.push({
        productId: product.id,
        name: product.name,
        price: unitPrice,
        hpp: unitHpp,
        quantity: item.quantity,
        subtotal,
        merchantId: product.merchantId,
        currentStock,
      });
      total += subtotal;
      hppTotal += itemHppTotal;
      merchantIds.add(product.merchantId);
    }

    // Write phase: kurangi stok, buat order, dan catat cashflow dalam satu transaksi atomik
    for (const item of resolvedItems) {
      tx.update('products', item.productId, {
        stock: item.currentStock - item.quantity,
      });
    }

    const orderItems = resolvedItems.map(({ currentStock, ...rest }) => rest);
    const primaryMerchantId = orderItems[0].merchantId;
    const grossProfit = total - hppTotal;
    const netProfit = grossProfit;

    const order = tx.create('orders', {
      buyerId,
      merchantId: primaryMerchantId,
      merchantIds: Array.from(merchantIds),
      items: orderItems,
      total,
      hppTotal,
      grossProfit,
      netProfit,
      status: 'pending',
      paymentMethod,
      channel,
      note: data.note || '',
      customerName: data.customerName || '',
      customerPhone: data.customerPhone || '',
      stockRestored: false,
      cashflowReversed: false,
      cashflowIds: [],
    });

    const cashflowIds = [];
    for (const item of orderItems) {
      const itemHppTotal = Number(item.hpp || 0) * Number(item.quantity || 1);
      const itemGrossProfit = item.subtotal - itemHppTotal;
      const cf = tx.create('cashflows', {
        merchantId: item.merchantId,
        type: 'income',
        category: 'penjualan',
        amount: item.subtotal,
        hppTotal: itemHppTotal,
        grossProfit: itemGrossProfit,
        netProfit: itemGrossProfit,
        paymentMethod,
        channel,
        voided: false,
        description: `Penjualan (${payLabel}): ${item.name} x${item.quantity}`,
        orderId: order.id,
        productId: item.productId,
      });
      cashflowIds.push(cf.id);
    }

    return tx.update('orders', order.id, { cashflowIds });
  });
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

  let fallbackCashflowIds = [];
  if (status === 'cancelled') {
    const preOrder = await store.orders().getById(id);
    if (preOrder && !preOrder.cashflowIds?.length) {
      const related = await store
        .cashflows()
        .find((c) => c.orderId === id && c.type === 'income' && !c.voided);
      fallbackCashflowIds = related.map((c) => c.id);
    }
  }

  return store.runTransaction(async (tx) => {
    const order = await tx.get('orders', id);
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
      const qtyByProduct = new Map();
      for (const item of order.items || []) {
        const qty = Number(item.quantity || 0);
        qtyByProduct.set(item.productId, (qtyByProduct.get(item.productId) || 0) + qty);
      }

      // Read phase
      const productSnaps = [];
      if (!order.stockRestored) {
        for (const [productId, qty] of qtyByProduct.entries()) {
          const product = await tx.get('products', productId);
          if (product) productSnaps.push({ product, qty });
        }
      }

      const cashflowSnaps = [];
      if (!order.cashflowReversed) {
        const allCashflowIds = Array.from(
          new Set([...(order.cashflowIds || []), ...fallbackCashflowIds])
        );
        for (const cfId of allCashflowIds) {
          const cf = await tx.get('cashflows', cfId);
          if (cf && cf.orderId === order.id && cf.type === 'income' && !cf.voided) {
            cashflowSnaps.push(cf);
          }
        }
      }

      // Write phase
      for (const { product, qty } of productSnaps) {
        tx.update('products', product.id, {
          stock: Number(product.stock || 0) + qty,
        });
      }

      for (const cf of cashflowSnaps) {
        tx.update('cashflows', cf.id, {
          voided: true,
          voidedAt: nowIso,
          voidReason: reason || 'Pesanan dibatalkan',
        });
      }

      return tx.update('orders', id, {
        status: 'cancelled',
        cancelledAt: nowIso,
        cancelReason: reason || '',
        stockRestored: true,
        cashflowReversed: true,
      });
    }

    return tx.update('orders', id, { status });
  });
}
