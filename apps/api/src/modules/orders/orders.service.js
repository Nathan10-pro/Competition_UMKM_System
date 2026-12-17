import { nanoid } from 'nanoid';
import { store } from '../../lib/store.js';
import { AppError } from '../../middleware/error.js';
import { getQrisGateway, QRIS_DEFAULT_EXPIRY_MINUTES } from '../payments/qris.gateway.js';

const PAYMENT_LABELS = {
  cash: 'Tunai',
  qris: 'QRIS',
  transfer: 'Transfer Bank',
  debt: 'Hutang',
};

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

async function createTransferReservationOrder(buyerId, data) {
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

function orderHasMerchant(order, merchantId) {
  return Boolean(order.merchantId === merchantId || order.merchantIds?.includes(merchantId));
}

function assertOrderViewer(order, user) {
  if (!user) throw new AppError('Belum terautentikasi', 401);
  const isBuyer = order.buyerId === user.id;
  const isMerchant = user.role === 'merchant' && orderHasMerchant(order, user.id);
  const isCuratorOrAdmin = user.role === 'curator' || user.role === 'admin';

  if (!isBuyer && !isMerchant && !isCuratorOrAdmin) {
    throw new AppError('Akses ditolak', 403);
  }
}

function mergeRequestedItems(rawItems = []) {
  const mergedItems = [];
  const itemByProductId = new Map();
  for (const raw of rawItems) {
    const qty = Number(raw.quantity || 0);
    if (itemByProductId.has(raw.productId)) {
      itemByProductId.get(raw.productId).quantity += qty;
    } else {
      const entry = { productId: raw.productId, quantity: qty };
      itemByProductId.set(raw.productId, entry);
      mergedItems.push(entry);
    }
  }
  return mergedItems;
}

function computeRemainingSeconds(order, nowMs = Date.now()) {
  if (!order?.qris?.expiresAt || order.paymentStatus !== 'PENDING') return 0;
  const expiresAtMs = Date.parse(order.qris.expiresAt);
  if (!Number.isFinite(expiresAtMs)) return 0;
  return Math.max(0, Math.ceil((expiresAtMs - nowMs) / 1000));
}

export async function syncExpiredQrisIfNeeded(order, nowMs = Date.now()) {
  if (!order || order.paymentMethod !== 'qris' || order.paymentStatus !== 'PENDING') {
    return order;
  }
  const expiresAtMs = Date.parse(order.qris?.expiresAt || '');
  if (!Number.isFinite(expiresAtMs) || nowMs < expiresAtMs) {
    return order;
  }

  return store.runTransaction(async (tx) => {
    const fresh = await tx.get('orders', order.id);
    if (!fresh) return null;
    if (fresh.paymentStatus !== 'PENDING') {
      return fresh;
    }
    const freshExpMs = Date.parse(fresh.qris?.expiresAt || '');
    if (!Number.isFinite(freshExpMs) || nowMs < freshExpMs) {
      return fresh;
    }
    return tx.update('orders', fresh.id, {
      paymentStatus: 'EXPIRED',
      expiredAt: new Date(nowMs).toISOString(),
    });
  });
}

export async function settleOrderAsPaid(
  orderId,
  {
    gatewayOrderId = null,
    gatewayTransactionId = null,
    paidAt = null,
    verifiedVia = 'webhook',
    nowMs = Date.now(),
  } = {}
) {
  return store.runTransaction(async (tx) => {
    const order = await tx.get('orders', orderId);
    if (!order) throw new AppError('Pesanan tidak ditemukan', 404);

    // Idempoten: cegah satu pesanan tercatat lunas / potong stok dua kali
    if (order.paymentStatus === 'PAID' || order.stockDeducted === true) {
      return order;
    }

    const qtyByProduct = new Map();
    for (const item of order.items || []) {
      const qty = Number(item.quantity || 0);
      qtyByProduct.set(item.productId, (qtyByProduct.get(item.productId) || 0) + qty);
    }

    // Read phase: validasi stok semua produk sebelum mutasi
    const productSnaps = [];
    for (const [productId, qty] of qtyByProduct.entries()) {
      const product = await tx.get('products', productId);
      if (!product) {
        throw new AppError(`Produk ${productId} tidak ditemukan saat pelunasan`, 404);
      }
      const currentStock = Number(product.stock || 0);
      if (currentStock < qty) {
        throw new AppError(
          `Stok ${product.name} tidak mencukupi untuk menyelesaikan pelunasan (tersedia: ${currentStock})`,
          409
        );
      }
      productSnaps.push({ product, qty, currentStock });
    }

    // Write phase: kurangi stok + bagi pemasukan cashflow ke tiap UMKM secara atomik
    for (const { product, qty, currentStock } of productSnaps) {
      tx.update('products', product.id, {
        stock: currentStock - qty,
      });
    }

    const payLabel = PAYMENT_LABELS[order.paymentMethod] || 'QRIS';
    const settledIso = paidAt || new Date(nowMs).toISOString();
    const cashflowIds = [];

    for (const item of order.items || []) {
      const itemHppTotal = Number(item.hpp || 0) * Number(item.quantity || 1);
      const itemGrossProfit = Number(item.subtotal || 0) - itemHppTotal;
      const cf = tx.create('cashflows', {
        merchantId: item.merchantId || order.merchantId,
        type: 'income',
        category: 'penjualan',
        amount: Number(item.subtotal || 0),
        hppTotal: itemHppTotal,
        grossProfit: itemGrossProfit,
        netProfit: itemGrossProfit,
        paymentMethod: order.paymentMethod || 'qris',
        channel: order.channel || 'pos',
        voided: false,
        description: `Penjualan (${payLabel}): ${item.name} x${item.quantity}`,
        orderId: order.id,
        productId: item.productId,
        transactionCode: order.transactionCode || null,
        createdAt: settledIso,
      });
      cashflowIds.push(cf.id);
    }

    const nextOrderStatus =
      order.channel === 'pos'
        ? 'completed'
        : order.status === 'pending' || order.status === 'cancelled'
          ? 'confirmed'
          : order.status;

    const updatedQris = order.qris
      ? {
          ...order.qris,
          simulatedState: 'PAID',
          paidAt: settledIso,
        }
      : null;

    return tx.update('orders', order.id, {
      status: nextOrderStatus,
      paymentStatus: 'PAID',
      paidAt: settledIso,
      paidGatewayOrderId: gatewayOrderId || order.qris?.gatewayOrderId || null,
      paidGatewayTransactionId: gatewayTransactionId || order.qris?.gatewayTransactionId || null,
      verifiedVia,
      stockDeducted: true,
      cashflowRecorded: true,
      stockRestored: false,
      cashflowReversed: false,
      cashflowIds,
      ...(updatedQris ? { qris: updatedQris } : {}),
    });
  });
}

export async function createOrder(buyerId, data, { nowMs = Date.now() } = {}) {
  const channel = data.channel || 'marketplace';
  if (!data.paymentMethod || (data.paymentMethod === 'transfer' && channel !== 'pos')) {
    return createTransferReservationOrder(buyerId, data);
  }
  const mergedItems = mergeRequestedItems(data.items);
  const paymentMethod = data.paymentMethod || 'cash';
  const payLabel = PAYMENT_LABELS[paymentMethod] || 'Tunai';
  const transactionCode = `TRX-${nanoid(6).toUpperCase()}`;

  if (paymentMethod === 'debt') {
    if (channel !== 'pos') {
      throw new AppError('Metode hutang hanya tersedia untuk transaksi Kasir Mini (POS)', 400);
    }
    const custName = String(data.customerName || '').trim();
    const custPhoneDigits = String(data.customerPhone || '').replace(/\D/g, '');
    if (custName.length < 2) {
      throw new AppError('Nama pelanggan wajib diisi untuk transaksi hutang', 400);
    }
    if (custPhoneDigits.length < 8) {
      throw new AppError('Nomor telepon/WhatsApp pelanggan wajib diisi dengan benar untuk transaksi hutang', 400);
    }
  }

  // Jalur QRIS Dynamic (masa berlaku 5 menit): status awal PENDING, stok & cashflow dipotong saat PAID
  if (paymentMethod === 'qris') {
    const orderId = nanoid(12);
    const gatewayOrderId = `${transactionCode}-1`;

    // Pra-baca produk di luar panggilan jaringan gateway untuk menghitung nominal QRIS
    let preTotal = 0;
    let primaryMerchantName = 'KaryaLoka UMKM';
    for (const item of mergedItems) {
      const prod = await store.products().getById(item.productId);
      if (!prod) throw new AppError(`Produk ${item.productId} tidak ditemukan`, 404);
      if (Number(prod.stock || 0) < item.quantity) {
        throw new AppError(`Stok ${prod.name} tidak cukup (tersedia: ${prod.stock})`, 400);
      }
      preTotal += Number(prod.price || 0) * item.quantity;
    }

    const qrisSession = await getQrisGateway().createDynamicQris({
      gatewayOrderId,
      amount: preTotal,
      merchantName: primaryMerchantName,
      expiryMinutes: QRIS_DEFAULT_EXPIRY_MINUTES,
      nowMs,
    });

    return store.runTransaction(async (tx) => {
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
        });
        total += subtotal;
        hppTotal += itemHppTotal;
        merchantIds.add(product.merchantId);
      }

      const primaryMerchantId = resolvedItems[0].merchantId;
      const grossProfit = total - hppTotal;

      return tx.create('orders', {
        id: orderId,
        transactionCode,
        buyerId,
        merchantId: primaryMerchantId,
        merchantIds: Array.from(merchantIds),
        items: resolvedItems,
        total,
        hppTotal,
        grossProfit,
        netProfit: grossProfit,
        status: 'pending',
        paymentMethod: 'qris',
        paymentStatus: 'PENDING',
        channel,
        note: data.note || '',
        customerName: data.customerName || '',
        customerPhone: data.customerPhone || '',
        stockDeducted: false,
        cashflowRecorded: false,
        stockRestored: false,
        cashflowReversed: false,
        cashflowIds: [],
        qris: {
          ...qrisSession,
          amount: total,
          attemptNumber: 1,
        },
        qrisHistory: [],
        createdAt: new Date(nowMs).toISOString(),
      });
    });
  }

  // Jalur Hutang (Piutang): kurangi stok secara aman, tandai UNPAID, JANGAN catat cashflow dulu
  if (paymentMethod === 'debt') {
    return store.runTransaction(async (tx) => {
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

      for (const item of resolvedItems) {
        tx.update('products', item.productId, {
          stock: item.currentStock - item.quantity,
        });
      }

      const orderItems = resolvedItems.map(({ currentStock, ...rest }) => rest);
      const primaryMerchantId = orderItems[0].merchantId;
      const grossProfit = total - hppTotal;
      const nowIso = new Date(nowMs).toISOString();

      return tx.create('orders', {
        transactionCode,
        buyerId,
        merchantId: primaryMerchantId,
        merchantIds: Array.from(merchantIds),
        items: orderItems,
        total,
        hppTotal,
        grossProfit,
        netProfit: grossProfit,
        status: 'confirmed',
        paymentMethod: 'debt',
        paymentStatus: 'UNPAID',
        paidAt: null,
        debtSettledAt: null,
        debtSettlementMethod: null,
        channel,
        note: data.note || '',
        customerName: String(data.customerName || '').trim(),
        customerPhone: String(data.customerPhone || '').trim(),
        stockDeducted: true,
        cashflowRecorded: false,
        stockRestored: false,
        cashflowReversed: false,
        cashflowIds: [],
        createdAt: nowIso,
      });
    });
  }

  // Jalur Tunai / Non-QRIS: langsung PAID, kurangi stok & catat cashflow secara atomik
  return store.runTransaction(async (tx) => {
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

    for (const item of resolvedItems) {
      tx.update('products', item.productId, {
        stock: item.currentStock - item.quantity,
      });
    }

    const orderItems = resolvedItems.map(({ currentStock, ...rest }) => rest);
    const primaryMerchantId = orderItems[0].merchantId;
    const grossProfit = total - hppTotal;
    const netProfit = grossProfit;
    const nowIso = new Date(nowMs).toISOString();

    const order = tx.create('orders', {
      transactionCode,
      buyerId,
      merchantId: primaryMerchantId,
      merchantIds: Array.from(merchantIds),
      items: orderItems,
      total,
      hppTotal,
      grossProfit,
      netProfit,
      status: channel === 'pos' ? 'completed' : 'pending',
      paymentMethod,
      paymentStatus: 'PAID',
      paidAt: nowIso,
      channel,
      note: data.note || '',
      customerName: data.customerName || '',
      customerPhone: data.customerPhone || '',
      stockDeducted: true,
      cashflowRecorded: true,
      stockRestored: false,
      cashflowReversed: false,
      cashflowIds: [],
      createdAt: nowIso,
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
        transactionCode,
        createdAt: nowIso,
      });
      cashflowIds.push(cf.id);
    }

    return tx.update('orders', order.id, { cashflowIds });
  });
}

export async function listOrders({ buyerId, merchantId, status }, { nowMs = Date.now() } = {}) {
  let orders = await store.orders().getAll();

  if (buyerId) orders = orders.filter((o) => o.buyerId === buyerId);
  if (merchantId) {
    orders = orders.filter((o) => orderHasMerchant(o, merchantId));
  }
  if (status) orders = orders.filter((o) => o.status === status);

  const synced = await Promise.all(orders.map((o) => syncExpiredQrisIfNeeded(o, nowMs)));
  const clean = synced.filter(Boolean);
  clean.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  return clean;
}

export async function getOrder(id, user, { nowMs = Date.now() } = {}) {
  const order = await store.orders().getById(id);
  if (!order) throw new AppError('Pesanan tidak ditemukan', 404);
  assertOrderViewer(order, user);
  return syncExpiredQrisIfNeeded(order, nowMs);
}

export async function getPaymentStatus(id, user, { nowMs = Date.now() } = {}) {
  let order = await getOrder(id, user, { nowMs });

  // Untuk provider eksternal (Midtrans), sinkronkan status langsung ke gateway saat polling
  // agar kasir di localhost maupun server langsung mendeteksi PAID meskipun webhook terlambat.
  if (
    order &&
    order.paymentMethod === 'qris' &&
    order.paymentStatus === 'PENDING' &&
    order.qris?.provider === 'midtrans'
  ) {
    const lastCheckMs = order.lastReconciledAt ? Date.parse(order.lastReconciledAt) : 0;
    if (!Number.isFinite(lastCheckMs) || nowMs - lastCheckMs >= 3500) {
      const synced = await reconcileOrderPayment(id, user, { nowMs });
      order = synced.order;
    }
  }

  return {
    order,
    serverTime: new Date(nowMs).toISOString(),
    remainingSeconds: computeRemainingSeconds(order, nowMs),
  };
}

export async function reconcileOrderPayment(id, user, { nowMs = Date.now() } = {}) {
  const initialOrder = await store.orders().getById(id);
  if (!initialOrder) throw new AppError('Pesanan tidak ditemukan', 404);
  assertOrderViewer(initialOrder, user);

  if (initialOrder.paymentMethod !== 'qris' || initialOrder.paymentStatus === 'PAID') {
    return {
      order: initialOrder,
      checkResult: 'PAID',
      remainingSeconds: 0,
    };
  }

  if (initialOrder.status === 'cancelled' || initialOrder.paymentStatus === 'CANCELLED') {
    return {
      order: initialOrder,
      checkResult: 'CANCELLED',
      remainingSeconds: 0,
    };
  }

  const gateway = getQrisGateway();
  const attemptsToCheck = [
    ...(initialOrder.qris ? [initialOrder.qris] : []),
    ...((initialOrder.qrisHistory || []).slice().reverse()),
  ];

  let check = { status: 'EXPIRED', rawStatus: 'no_attempt' };
  let matchedAttempt = initialOrder.qris || null;

  for (const attempt of attemptsToCheck) {
    const res = await gateway.checkGatewayStatus({
      gatewayOrderId: attempt.gatewayOrderId,
      qris: attempt,
      nowMs,
    });
    if (res.status === 'PAID') {
      check = res;
      matchedAttempt = attempt;
      break;
    }
    if (attempt === initialOrder.qris) {
      check = res;
      matchedAttempt = attempt;
    }
  }

  // Jika pembayaran ditemukan di gateway (walau status lokal sempat EXPIRED), proses sebagai PAID!
  if (check.status === 'PAID') {
    const settled = await settleOrderAsPaid(initialOrder.id, {
      gatewayOrderId: matchedAttempt?.gatewayOrderId,
      gatewayTransactionId: matchedAttempt?.gatewayTransactionId,
      paidAt: check.paidAt,
      verifiedVia: 'reconciliation',
      nowMs,
    });
    return {
      order: settled,
      checkResult: 'PAID',
      remainingSeconds: 0,
    };
  }

  const nowIso = new Date(nowMs).toISOString();
  const updated = await store.runTransaction(async (tx) => {
    const fresh = await tx.get('orders', initialOrder.id);
    if (!fresh) throw new AppError('Pesanan tidak ditemukan', 404);
    if (fresh.paymentStatus === 'PAID' || fresh.paymentStatus === 'CANCELLED') {
      return fresh;
    }

    const expiresAtMs = Date.parse(fresh.qris?.expiresAt || '');
    let nextPaymentStatus = check.status;
    if (
      nextPaymentStatus === 'PENDING' &&
      Number.isFinite(expiresAtMs) &&
      nowMs >= expiresAtMs
    ) {
      nextPaymentStatus = 'EXPIRED';
    }

    return tx.update('orders', fresh.id, {
      paymentStatus: nextPaymentStatus,
      lastReconciledAt: nowIso,
      ...(nextPaymentStatus === 'EXPIRED' && !fresh.expiredAt ? { expiredAt: nowIso } : {}),
    });
  });

  return {
    order: updated,
    checkResult: updated.paymentStatus,
    remainingSeconds: computeRemainingSeconds(updated, nowMs),
  };
}

export async function regenerateOrderQris(id, user, { nowMs = Date.now() } = {}) {
  const order = await store.orders().getById(id);
  if (!order) throw new AppError('Pesanan tidak ditemukan', 404);
  assertOrderViewer(order, user);

  if (order.paymentMethod !== 'qris') {
    throw new AppError('Pesanan ini tidak menggunakan metode QRIS', 400);
  }
  if (order.status === 'cancelled' || order.paymentStatus === 'CANCELLED') {
    throw new AppError('Transaksi yang sudah dibatalkan tidak dapat dibuatkan QRIS baru', 400);
  }

  // Wajib cek ulang ke payment gateway sebelum mengizinkan pembuatan QRIS baru
  const reconciled = await reconcileOrderPayment(id, user, { nowMs });
  if (reconciled.order.paymentStatus === 'PAID') {
    return {
      order: reconciled.order,
      regenerated: false,
      alreadyPaid: true,
      remainingSeconds: 0,
    };
  }
  if (reconciled.order.paymentStatus === 'VERIFYING') {
    throw new AppError(
      'Status pembayaran sebelumnya sedang diverifikasi oleh payment gateway. Cek kembali beberapa saat lagi sebelum membuat QRIS baru.',
      409
    );
  }

  // Pastikan stok masih tersedia sebelum menerbitkan QRIS baru
  for (const item of reconciled.order.items || []) {
    const prod = await store.products().getById(item.productId);
    if (!prod || Number(prod.stock || 0) < Number(item.quantity || 0)) {
      throw new AppError(
        `Stok ${prod?.name || item.name} tidak lagi mencukupi untuk membuat QRIS baru`,
        409
      );
    }
  }

  const nextAttemptNumber = Number(reconciled.order.qris?.attemptNumber || 1) + 1;
  const txCode = reconciled.order.transactionCode || `TRX-${order.id.slice(0, 6).toUpperCase()}`;
  const gatewayOrderId = `${txCode}-${nextAttemptNumber}`;

  const newQris = await getQrisGateway().createDynamicQris({
    gatewayOrderId,
    amount: reconciled.order.total,
    expiryMinutes: QRIS_DEFAULT_EXPIRY_MINUTES,
    nowMs,
  });

  const nowIso = new Date(nowMs).toISOString();
  const updated = await store.runTransaction(async (tx) => {
    const fresh = await tx.get('orders', id);
    if (!fresh) throw new AppError('Pesanan tidak ditemukan', 404);
    if (fresh.paymentStatus === 'PAID') return fresh;
    if (fresh.status === 'cancelled' || fresh.paymentStatus === 'CANCELLED') {
      throw new AppError('Transaksi sudah dibatalkan', 400);
    }

    const history = Array.isArray(fresh.qrisHistory) ? [...fresh.qrisHistory] : [];
    if (fresh.qris) {
      history.push({
        ...fresh.qris,
        supersededAt: nowIso,
      });
    }

    return tx.update('orders', id, {
      transactionCode: txCode,
      paymentStatus: 'PENDING',
      expiredAt: null,
      qris: {
        ...newQris,
        amount: fresh.total,
        attemptNumber: nextAttemptNumber,
      },
      qrisHistory: history,
    });
  });

  if (updated.paymentStatus === 'PAID') {
    return {
      order: updated,
      regenerated: false,
      alreadyPaid: true,
      remainingSeconds: 0,
    };
  }

  return {
    order: updated,
    regenerated: true,
    alreadyPaid: false,
    remainingSeconds: computeRemainingSeconds(updated, nowMs),
  };
}

export async function handlePaymentWebhook(payload, { nowMs = Date.now() } = {}) {
  const parsed = getQrisGateway().parseWebhookPayload(payload);

  const allOrders = await store.orders().getAll();
  const matchedOrder = allOrders.find(
    (o) =>
      o.qris?.gatewayOrderId === parsed.gatewayOrderId ||
      (Array.isArray(o.qrisHistory) &&
        o.qrisHistory.some((h) => h.gatewayOrderId === parsed.gatewayOrderId))
  );

  if (!matchedOrder) {
    throw new AppError(`Order untuk transaksi gateway ${parsed.gatewayOrderId} tidak ditemukan`, 404);
  }

  if (
    parsed.grossAmount !== null &&
    Number.isFinite(parsed.grossAmount) &&
    Math.round(parsed.grossAmount) !== Math.round(Number(matchedOrder.total || 0))
  ) {
    throw new AppError('Nominal pembayaran pada webhook tidak cocok dengan total pesanan', 400);
  }

  // Aturan penting: status EXPIRED tidak boleh menghalangi webhook pembayaran valid yang terlambat!
  if (parsed.status === 'PAID') {
    return settleOrderAsPaid(matchedOrder.id, {
      gatewayOrderId: parsed.gatewayOrderId,
      gatewayTransactionId: parsed.gatewayTransactionId,
      verifiedVia: 'webhook',
      nowMs,
    });
  }

  // Status non-PAID hanya berlaku jika cocok dengan QRIS aktif saat ini dan order belum PAID
  return store.runTransaction(async (tx) => {
    const fresh = await tx.get('orders', matchedOrder.id);
    if (!fresh) throw new AppError('Pesanan tidak ditemukan', 404);
    if (fresh.paymentStatus === 'PAID' || fresh.paymentStatus === 'CANCELLED') {
      return fresh;
    }
    if (fresh.qris?.gatewayOrderId !== parsed.gatewayOrderId) {
      return fresh;
    }

    const nowIso = new Date(nowMs).toISOString();
    return tx.update('orders', fresh.id, {
      paymentStatus: parsed.status,
      ...(parsed.status === 'EXPIRED' && !fresh.expiredAt ? { expiredAt: nowIso } : {}),
    });
  });
}

export async function simulateQrisEvent(id, user, action, { nowMs = Date.now() } = {}) {
  const order = await store.orders().getById(id);
  if (!order) throw new AppError('Pesanan tidak ditemukan', 404);
  assertOrderViewer(order, user);

  if (order.paymentMethod !== 'qris' || !order.qris) {
    throw new AppError('Pesanan ini bukan transaksi QRIS Dynamic', 400);
  }
  if (order.qris.provider !== 'simulator') {
    throw new AppError('Simulasi hanya tersedia pada mode simulator sandbox', 400);
  }
  if (order.paymentStatus === 'PAID') {
    return order;
  }

  const nowIso = new Date(nowMs).toISOString();

  if (action === 'pay') {
    await store.runTransaction(async (tx) => {
      const fresh = await tx.get('orders', id);
      if (!fresh || fresh.paymentStatus === 'PAID') return fresh;
      return tx.update('orders', id, {
        qris: {
          ...fresh.qris,
          simulatedState: 'PAID',
          simulatedPaidAt: nowIso,
        },
      });
    });

    return handlePaymentWebhook(
      {
        order_id: order.qris.gatewayOrderId,
        status_code: '200',
        gross_amount: String(order.total),
        transaction_status: 'settlement',
      },
      { nowMs }
    );
  }

  if (action === 'pay_delayed_webhook') {
    // Pembeli sudah berhasil bayar di gateway, tetapi webhook belum sampai ke kasir
    return store.runTransaction(async (tx) => {
      const fresh = await tx.get('orders', id);
      if (!fresh || fresh.paymentStatus === 'PAID') return fresh;
      return tx.update('orders', id, {
        qris: {
          ...fresh.qris,
          simulatedState: 'PAID',
          simulatedPaidAt: nowIso,
        },
      });
    });
  }

  if (action === 'expire_now') {
    const pastIso = new Date(nowMs - 1000).toISOString();
    return store.runTransaction(async (tx) => {
      const fresh = await tx.get('orders', id);
      if (!fresh || fresh.paymentStatus === 'PAID') return fresh;
      return tx.update('orders', id, {
        paymentStatus: 'EXPIRED',
        expiredAt: nowIso,
        qris: {
          ...fresh.qris,
          expiresAt: pastIso,
        },
      });
    });
  }

  if (action === 'uncertain') {
    return store.runTransaction(async (tx) => {
      const fresh = await tx.get('orders', id);
      if (!fresh || fresh.paymentStatus === 'PAID') return fresh;
      return tx.update('orders', id, {
        qris: {
          ...fresh.qris,
          simulatedState: 'VERIFYING',
        },
      });
    });
  }

  if (action === 'fail') {
    return store.runTransaction(async (tx) => {
      const fresh = await tx.get('orders', id);
      if (!fresh || fresh.paymentStatus === 'PAID') return fresh;
      return tx.update('orders', id, {
        paymentStatus: 'FAILED',
        qris: {
          ...fresh.qris,
          simulatedState: 'FAILED',
        },
      });
    });
  }

  throw new AppError('Aksi simulasi tidak dikenali', 400);
}

export async function updateStatus(id, actorOrMerchantId, status, reason = '') {
  const actor =
    typeof actorOrMerchantId === 'string'
      ? { id: actorOrMerchantId, role: 'merchant' }
      : { id: actorOrMerchantId?.id, role: actorOrMerchantId?.role };

  let fallbackCashflowIds = [];
  if (status === 'cancelled') {
    const preOrder = await store.orders().getById(id);
    if (preOrder?.source === 'pos') {
      throw new AppError('Status transaksi Kasir Mini sudah final', 409);
    }
    if (preOrder?.source === 'online' && actor.role === 'merchant' && orderHasMerchant(preOrder, actor.id)) {
      throw new AppError('Aksi ini tidak diizinkan untuk role Anda', 403);
    }
    if (preOrder?.source === 'online' && actor.role === 'merchant') {
      throw new AppError('Anda tidak memiliki akses ke pesanan ini', 403);
    }
    if (preOrder?.reservedAt && preOrder.paymentStatus === 'pending') {
      const isBuyer = actor.role === 'buyer' && preOrder.buyerId === actor.id;
      const isMerchant = actor.role === 'merchant' && orderHasMerchant(preOrder, actor.id);
      const isAdminOrCurator = actor.role === 'admin' || actor.role === 'curator';
      if (!isBuyer && !isMerchant && !isAdminOrCurator) {
        throw new AppError('Anda tidak memiliki akses ke pesanan ini', 403);
      }
      if (isBuyer && preOrder.status !== 'pending') {
        throw new AppError('Pembeli hanya dapat membatalkan pesanan sebelum pembayaran diverifikasi', 403);
      }
      return releaseOrderReservation(preOrder, 'cancelled', reason || 'Dibatalkan oleh pembeli');
    }
    if (preOrder && !preOrder.cashflowIds?.length && preOrder.cashflowRecorded !== false) {
      const related = await store
        .cashflows()
        .find((c) => c.orderId === id && c.type === 'income' && !c.voided);
      fallbackCashflowIds = related.map((c) => c.id);
    }
  }

  return store.runTransaction(async (tx) => {
    const order = await tx.get('orders', id);
    if (!order) throw new AppError('Pesanan tidak ditemukan', 404);
    if (order.source === 'pos') {
      throw new AppError('Status transaksi Kasir Mini sudah final', 409);
    }

    const isMerchant = actor.role === 'merchant' && orderHasMerchant(order, actor.id);
    const isBuyer = actor.role === 'buyer' && order.buyerId === actor.id;
    const isCurator = actor.role === 'curator' || actor.role === 'admin';

    if (!isMerchant && !isBuyer && !isCurator) {
      throw new AppError('Anda tidak memiliki akses ke pesanan ini', 403);
    }

    if (isBuyer && !isMerchant && !isCurator) {
      if (status !== 'cancelled' || order.status !== 'pending') {
        throw new AppError('Pembeli hanya dapat membatalkan pesanan berstatus pending', 403);
      }
    }

    if (order.status === 'cancelled' || order.status === 'expired') {
      if (status === 'cancelled' && order.status === 'cancelled') {
        return order;
      }
      throw new AppError('Pesanan yang sudah dibatalkan tidak dapat diubah statusnya lagi', 400);
    }

    if (
      status !== 'cancelled' &&
      order.paymentMethod === 'qris' &&
      order.paymentStatus &&
      String(order.paymentStatus).toUpperCase() !== 'PAID'
    ) {
      throw new AppError(
        `Pesanan QRIS belum lunas (status pembayaran: ${order.paymentStatus}). Tunggu pembayaran atau cek lewat Update Payment Info.`,
        400
      );
    }

    if (
      status !== 'cancelled' &&
      order.source === 'online' &&
      order.paymentStatus &&
      String(order.paymentStatus).toUpperCase() !== 'PAID'
    ) {
      throw new AppError('Pesanan hanya dapat diproses setelah pembayaran dikonfirmasi penjual', 409);
    }

    if (status === 'cancelled') {
      const nowIso = new Date().toISOString();
      const shouldRestoreStock = order.stockDeducted !== false && !order.stockRestored;
      const shouldReverseCashflow = order.cashflowRecorded !== false && !order.cashflowReversed;

      const qtyByProduct = new Map();
      if (shouldRestoreStock) {
        for (const item of order.items || []) {
          const qty = Number(item.quantity || 0);
          qtyByProduct.set(item.productId, (qtyByProduct.get(item.productId) || 0) + qty);
        }
      }

      // Read phase
      const productSnaps = [];
      if (shouldRestoreStock) {
        for (const [productId, qty] of qtyByProduct.entries()) {
          const product = await tx.get('products', productId);
          if (product) productSnaps.push({ product, qty });
        }
      }

      const cashflowSnaps = [];
      if (shouldReverseCashflow) {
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
        paymentStatus: 'CANCELLED',
        cancelledAt: nowIso,
        cancelReason: reason || '',
        stockRestored: shouldRestoreStock ? true : Boolean(order.stockRestored),
        cashflowReversed: shouldReverseCashflow ? true : Boolean(order.cashflowReversed),
      });
    }

    return tx.update('orders', id, { status });
  });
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

export async function settleDebtOrder(
  id,
  user,
  { settlementMethod = 'cash', note = '', nowMs = Date.now() } = {}
) {
  if (!user) throw new AppError('Belum terautentikasi', 401);

  return store.runTransaction(async (tx) => {
    const order = await tx.get('orders', id);
    if (!order) throw new AppError('Transaksi hutang tidak ditemukan', 404);

    const isMerchant = user.role === 'merchant' && orderHasMerchant(order, user.id);
    const isCurator = user.role === 'curator' || user.role === 'admin';
    if (!isMerchant && !isCurator) {
      throw new AppError('Anda tidak memiliki akses untuk melunasi transaksi ini', 403);
    }

    if (order.paymentMethod !== 'debt') {
      throw new AppError('Transaksi ini bukan transaksi hutang', 400);
    }

    if (order.status === 'cancelled' || order.paymentStatus === 'CANCELLED') {
      throw new AppError('Transaksi yang sudah dibatalkan tidak dapat dilunasi', 409);
    }

    // Tolak pelunasan ganda (idempoten & aman terhadap double-submit)
    if (order.paymentStatus === 'PAID' || order.cashflowRecorded === true) {
      throw new AppError('Hutang ini sudah dilunasi sebelumnya', 409);
    }

    const nowIso = new Date(nowMs).toISOString();
    const methodLabel = PAYMENT_LABELS[settlementMethod] || 'Tunai';
    const cashflowIds = [];

    for (const item of order.items || []) {
      const itemHppTotal = Number(item.hpp || 0) * Number(item.quantity || 1);
      const itemGrossProfit = Number(item.subtotal || 0) - itemHppTotal;
      const cf = tx.create('cashflows', {
        merchantId: item.merchantId || order.merchantId,
        type: 'income',
        category: 'penjualan',
        amount: Number(item.subtotal || 0),
        hppTotal: itemHppTotal,
        grossProfit: itemGrossProfit,
        netProfit: itemGrossProfit,
        paymentMethod: settlementMethod,
        settledDebt: true,
        channel: order.channel || 'pos',
        voided: false,
        description: `Pelunasan Hutang (${methodLabel}): ${item.name} x${item.quantity}`,
        orderId: order.id,
        productId: item.productId,
        transactionCode: order.transactionCode || null,
        createdAt: nowIso,
      });
      cashflowIds.push(cf.id);
    }

    return tx.update('orders', order.id, {
      status: 'completed',
      paymentStatus: 'PAID',
      paidAt: nowIso,
      debtSettledAt: nowIso,
      debtSettlementMethod: settlementMethod,
      debtSettlementNote: note || '',
      cashflowRecorded: true,
      cashflowIds,
    });
  });
}
