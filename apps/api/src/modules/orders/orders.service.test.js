import assert from 'node:assert/strict';
import { nanoid } from 'nanoid';
import test from 'node:test';
import { initStore, store } from '../../lib/store.js';
import {
  confirmMarketplacePayment,
  createOrder,
  createPosOrder,
  expirePendingOrders,
  getPaymentStatus,
  handlePaymentWebhook,
  reconcileOrderPayment,
  regenerateOrderQris,
  settleDebtOrder,
  simulateQrisEvent,
  updateStatus,
} from './orders.service.js';
import { createPosOrderSchema } from './orders.schema.js';
import { getSummary } from '../cashflow/cashflow.service.js';

await initStore();

async function createMerchantWithProduct({ stock = 5, merchantId = `pos-${nanoid(8)}` } = {}) {
  await store.merchants().create({
    id: merchantId,
    userId: merchantId,
    businessName: 'Kasir Test',
    city: 'Bandung',
    paymentProfile: {
      bankName: 'Bank Uji',
      accountName: 'Kasir Test',
      accountNumber: '1234567890',
      whatsappNumber: '6281234567890',
    },
  });
  const product = await store.products().create({
    id: `product-${nanoid(8)}`,
    merchantId,
    name: 'Produk Tes',
    category: 'Kuliner',
    price: 12_500,
    stock,
  });
  return { merchantId, product };
}

test('POS payment atomically creates a paid order, decrements stock and records cashflow', async () => {
  const { merchantId, product } = await createMerchantWithProduct();
  const data = createPosOrderSchema.parse({
    items: [
      { productId: product.id, quantity: 1 },
      { productId: product.id, quantity: 2 },
    ],
    paymentMethod: 'qris',
    customerName: 'Pelanggan Uji',
  });

  const order = await createPosOrder(merchantId, data);
  const updatedProduct = await store.products().getById(product.id);
  const cashflows = await store.cashflows().find((cashflow) => cashflow.orderId === order.id);

  assert.equal(order.source, 'pos');
  assert.equal(order.paymentStatus, 'paid');
  assert.equal(order.paymentMethod, 'qris');
  assert.equal(order.status, 'completed');
  assert.equal(order.cashierId, merchantId);
  assert.equal(order.items.length, 1);
  assert.equal(order.items[0].quantity, 3);
  assert.equal(order.total, 37_500);
  assert.equal(order.items[0].category, 'Kuliner');
  assert.equal(updatedProduct.stock, 2);
  assert.equal(cashflows.length, 1);
  assert.equal(cashflows[0].category, 'penjualan_pos');
  assert.equal(cashflows[0].paymentMethod, 'qris');
  assert.equal(cashflows[0].amount, order.total);
  await assert.rejects(
    () => updateStatus(order.id, { id: merchantId, role: 'merchant' }, 'cancelled'),
    (error) => error.status === 409
  );
});

test('POS rejects insufficient or foreign stock without writing an order or cashflow', async () => {
  const { merchantId, product } = await createMerchantWithProduct({ stock: 1 });
  const beforeOrders = (await store.orders().getAll()).length;
  const beforeCashflows = (await store.cashflows().getAll()).length;

  await assert.rejects(
    createPosOrder(merchantId, {
      items: [{ productId: product.id, quantity: 2 }],
      paymentMethod: 'tunai',
    }),
    /Stok .* tidak cukup/
  );

  const { product: otherProduct } = await createMerchantWithProduct();
  await assert.rejects(
    createPosOrder(merchantId, {
      items: [{ productId: otherProduct.id, quantity: 1 }],
      paymentMethod: 'tunai',
    }),
    /milik usaha Anda/
  );

  assert.equal((await store.products().getById(product.id)).stock, 1);
  assert.equal((await store.orders().getAll()).length, beforeOrders);
  assert.equal((await store.cashflows().getAll()).length, beforeCashflows);
});

test('concurrent POS checkouts cannot sell the same final unit twice', async () => {
  const { merchantId, product } = await createMerchantWithProduct({ stock: 1 });
  const results = await Promise.allSettled([
    createPosOrder(merchantId, {
      items: [{ productId: product.id, quantity: 1 }],
      paymentMethod: 'tunai',
    }),
    createPosOrder(merchantId, {
      items: [{ productId: product.id, quantity: 1 }],
      paymentMethod: 'tunai',
    }),
  ]);
  const successes = results.filter((result) => result.status === 'fulfilled');
  const failures = results.filter((result) => result.status === 'rejected');

  assert.equal(successes.length, 1);
  assert.equal(failures.length, 1);
  assert.equal(failures[0].reason.status, 409);
  assert.equal((await store.products().getById(product.id)).stock, 0);
  assert.equal(
    (await store.cashflows().find((cashflow) => cashflow.productId === product.id)).length,
    1
  );
});

test('unpaid online checkout does not reduce inventory or add income', async () => {
  const { merchantId, product } = await createMerchantWithProduct();
  const beforeCashflows = (await store.cashflows().getAll()).length;

  const order = await createOrder('buyer-test', {
    items: [{ productId: product.id, quantity: 2 }],
    note: '',
  });

  assert.equal(order.source, 'online');
  assert.equal(order.paymentStatus, 'pending');
  assert.equal((await store.products().getById(product.id)).stock, product.stock);
  assert.equal((await store.products().getById(product.id)).reservedStock, 2);
  assert.equal((await store.cashflows().getAll()).length, beforeCashflows);
  assert.equal(order.merchantId, merchantId);
  assert.equal(order.items[0].category, 'Kuliner');
});

test('checkout snapshots one configured seller payment profile and rejects mixed sellers', async () => {
  const first = await createMerchantWithProduct();
  const second = await createMerchantWithProduct();
  const order = await createOrder('buyer-split-checkout', {
    items: [{ productId: first.product.id, quantity: 1 }],
  });

  assert.deepEqual(order.paymentDetails, {
    businessName: 'Kasir Test',
    bankName: 'Bank Uji',
    accountName: 'Kasir Test',
    accountNumber: '1234567890',
    whatsappNumber: '6281234567890',
  });
  await assert.rejects(
    () => createOrder('buyer-split-checkout', {
      items: [
        { productId: first.product.id, quantity: 1 },
        { productId: second.product.id, quantity: 1 },
      ],
    }),
    (error) => error.status === 400
  );
});

test('checkout cannot start until the seller configures transfer and WhatsApp details', async () => {
  const merchantId = `no-payment-${nanoid(8)}`;
  await store.merchants().create({
    id: merchantId,
    userId: merchantId,
    businessName: 'Belum Atur Pembayaran',
    city: 'Bandung',
  });
  const product = await store.products().create({
    id: `product-${nanoid(8)}`,
    merchantId,
    name: 'Produk Tanpa Rekening',
    price: 10000,
    stock: 2,
  });

  await assert.rejects(
    () => createOrder('buyer-unconfigured-seller', {
      items: [{ productId: product.id, quantity: 1 }],
    }),
    (error) => error.status === 409
  );
  assert.equal(Number((await store.products().getById(product.id)).reservedStock || 0), 0);
});

test('concurrent marketplace checkouts cannot reserve the same final units', async () => {
  const { product } = await createMerchantWithProduct({ stock: 1 });
  const results = await Promise.allSettled([
    createOrder('buyer-hold-a', { items: [{ productId: product.id, quantity: 1 }] }),
    createOrder('buyer-hold-b', { items: [{ productId: product.id, quantity: 1 }] }),
  ]);
  const successes = results.filter((result) => result.status === 'fulfilled');
  const failures = results.filter((result) => result.status === 'rejected');

  assert.equal(successes.length, 1);
  assert.equal(failures.length, 1);
  assert.equal(failures[0].reason.status, 409);
  assert.equal((await store.products().getById(product.id)).stock, 1);
  assert.equal((await store.products().getById(product.id)).reservedStock, 1);
});

test('POS cannot consume stock reserved for an unpaid marketplace order', async () => {
  const { merchantId, product } = await createMerchantWithProduct({ stock: 2 });
  await createOrder('buyer-held-units', {
    items: [{ productId: product.id, quantity: 2 }],
  });

  await assert.rejects(
    () =>
      createPosOrder(merchantId, {
        items: [{ productId: product.id, quantity: 1 }],
        paymentMethod: 'tunai',
      }),
    /Stok .* tidak cukup/
  );
  assert.equal((await store.products().getById(product.id)).stock, 2);
  assert.equal((await store.products().getById(product.id)).reservedStock, 2);
});

test('seller payment confirmation consumes held stock and records income exactly once', async () => {
  const { merchantId, product } = await createMerchantWithProduct({ stock: 5 });
  const order = await createOrder('buyer-payment-test', {
    items: [{ productId: product.id, quantity: 2 }],
  });
  const beforeCashflows = (await store.cashflows().getAll()).length;

  await assert.rejects(
    () => confirmMarketplacePayment('other-seller', order.id),
    (error) => error.status === 403
  );
  const paid = await confirmMarketplacePayment(merchantId, order.id);
  const updatedProduct = await store.products().getById(product.id);
  const cashflows = await store.cashflows().find((item) => item.orderId === order.id);

  assert.equal(paid.paymentStatus, 'paid');
  assert.equal(paid.paymentConfirmedBy, merchantId);
  assert.equal(updatedProduct.stock, 3);
  assert.equal(updatedProduct.reservedStock, 0);
  assert.equal(cashflows.length, 1);
  assert.equal(cashflows[0].merchantId, merchantId);
  assert.equal(cashflows[0].category, 'penjualan_online');
  assert.equal((await store.cashflows().getAll()).length, beforeCashflows + 1);
  await assert.rejects(() => confirmMarketplacePayment(merchantId, order.id), (error) => error.status === 409);
});

test('concurrent seller payment confirmations only record stock and income once', async () => {
  const { merchantId, product } = await createMerchantWithProduct({ stock: 3 });
  const order = await createOrder('buyer-double-review', {
    items: [{ productId: product.id, quantity: 1 }],
  });

  const approvals = await Promise.allSettled([
    confirmMarketplacePayment(merchantId, order.id),
    confirmMarketplacePayment(merchantId, order.id),
  ]);
  assert.equal(approvals.filter((result) => result.status === 'fulfilled').length, 1);
  assert.equal(approvals.filter((result) => result.status === 'rejected').length, 1);
  assert.equal((await store.products().getById(product.id)).stock, 2);
  assert.equal((await store.products().getById(product.id)).reservedStock, 0);
  assert.equal((await store.cashflows().find((cashflow) => cashflow.orderId === order.id)).length, 1);
});

test('expiring or cancelling an unpaid order releases its stock hold', async () => {
  const { product } = await createMerchantWithProduct({ stock: 5 });
  const cancelledOrder = await createOrder('buyer-cancel-test', {
    items: [{ productId: product.id, quantity: 2 }],
  });
  assert.equal((await store.products().getById(product.id)).reservedStock, 2);

  const cancelled = await updateStatus(
    cancelledOrder.id,
    { id: 'buyer-cancel-test', role: 'buyer' },
    'cancelled'
  );
  assert.equal(cancelled.paymentStatus, 'cancelled');
  assert.equal((await store.products().getById(product.id)).reservedStock, 0);
  assert.equal((await store.products().getById(product.id)).stock, 5);

  const expiredOrder = await createOrder('buyer-expire-test', {
    items: [{ productId: product.id, quantity: 1 }],
  });
  await store.orders().update(expiredOrder.id, {
    expiresAt: new Date(Date.now() - 1000).toISOString(),
  });
  await expirePendingOrders();
  const expired = await store.orders().getById(expiredOrder.id);
  assert.equal(expired.paymentStatus, 'expired');
  assert.equal((await store.products().getById(product.id)).reservedStock, 0);
});

test('seller cannot cancel existing marketplace orders', async () => {
  const merchantId = 'ord_test_mrc_2';
  const otherMerchantId = 'ord_test_mrc_other';
  const productId = 'ord_test_prd_2';

  await store.merchants().create({
    id: merchantId,
    userId: merchantId,
    businessName: 'Toko Uji Batal',
    city: 'Bandung',
    category: 'Kriya',
    verified: true,
    paymentProfile: {
      bankName: 'Bank Uji',
      accountName: 'Toko Uji Batal',
      accountNumber: '1234567890',
      whatsappNumber: '6281234567890',
    },
  });
  await store.products().create({
    id: productId,
    merchantId,
    name: 'Anyaman Uji',
    price: 50000,
    hpp: 25000,
    stock: 8,
    category: 'Kriya',
  });

  const order = await createOrder('buyer-seller-cancel-test', {
    items: [{ productId, quantity: 1 }],
  });
  await assert.rejects(
    () => updateStatus(order.id, { id: otherMerchantId, role: 'merchant' }, 'cancelled'),
    (err) => err.status === 403
  );
  await assert.rejects(
    () => updateStatus(order.id, { id: merchantId, role: 'merchant' }, 'cancelled'),
    (err) => err.status === 403
  );
});

test('buyer can cancel own pending order only', async () => {
  const merchantId = 'ord_test_mrc_3';
  const buyerId = 'ord_test_buyer_3';
  const productId = 'ord_test_prd_3';

  await store.merchants().create({
    id: merchantId,
    userId: merchantId,
    businessName: 'Toko Uji Buyer Cancel',
    city: 'Yogyakarta',
    category: 'Agro',
    verified: true,
    paymentProfile: {
      bankName: 'Bank Uji',
      accountName: 'Toko Uji Buyer Cancel',
      accountNumber: '1234567890',
      whatsappNumber: '6281234567890',
    },
  });
  await store.products().create({
    id: productId,
    merchantId,
    name: 'Madu Uji',
    price: 40000,
    hpp: 20000,
    stock: 5,
    category: 'Agro',
  });

  const pendingOrder = await createOrder(buyerId, {
    items: [{ productId, quantity: 1 }],
  });
  const buyerCancelled = await updateStatus(
    pendingOrder.id,
    { id: buyerId, role: 'buyer' },
    'cancelled',
    'Salah pilih varian'
  );
  assert.equal(buyerCancelled.status, 'cancelled');
  assert.equal((await store.products().getById(productId)).stock, 5);

  const confirmedOrder = await createOrder(buyerId, {
    items: [{ productId, quantity: 1 }],
  });
  await confirmMarketplacePayment(merchantId, confirmedOrder.id);
  await updateStatus(confirmedOrder.id, { id: merchantId, role: 'merchant' }, 'confirmed');

  await assert.rejects(
    () => updateStatus(confirmedOrder.id, { id: buyerId, role: 'buyer' }, 'cancelled'),
    (err) => err.status === 403
  );
});

test('multi-item checkout rolls back atomically when a later item lacks stock', async () => {
  const merchantId = 'ord_atomic_mrc_1';
  const buyerId = 'ord_atomic_buyer_1';
  const prdA = 'ord_atomic_prd_a';
  const prdB = 'ord_atomic_prd_b';

  await store.merchants().create({
    id: merchantId,
    userId: merchantId,
    businessName: 'Toko Uji Atomik',
    city: 'Solo',
    category: 'Kuliner',
    verified: true,
  });
  await store.products().create({
    id: prdA,
    merchantId,
    name: 'Produk A',
    price: 20000,
    hpp: 10000,
    stock: 10,
    category: 'Kuliner',
  });
  await store.products().create({
    id: prdB,
    merchantId,
    name: 'Produk B',
    price: 30000,
    hpp: 15000,
    stock: 1,
    category: 'Kuliner',
  });

  await assert.rejects(
    () =>
      createOrder(buyerId, {
        items: [
          { productId: prdA, quantity: 3 },
          { productId: prdB, quantity: 5 },
        ],
      }),
    (err) => err.status === 400
  );

  assert.equal((await store.products().getById(prdA)).stock, 10);
  assert.equal((await store.products().getById(prdB)).stock, 1);
  const orders = await store.orders().find((o) => o.buyerId === buyerId);
  assert.equal(orders.length, 0);
  const cashflows = await store.cashflows().find((c) => c.merchantId === merchantId);
  assert.equal(cashflows.length, 0);
});

test('duplicate productId lines in one checkout are aggregated before stock check', async () => {
  const merchantId = 'ord_dup_mrc_1';
  const buyerId = 'ord_dup_buyer_1';
  const prdId = 'ord_dup_prd_1';

  await store.merchants().create({
    id: merchantId,
    userId: merchantId,
    businessName: 'Toko Uji Duplikat',
    city: 'Malang',
    category: 'Agro',
    verified: true,
  });
  await store.products().create({
    id: prdId,
    merchantId,
    name: 'Produk Duplikat',
    price: 15000,
    hpp: 8000,
    stock: 4,
    category: 'Agro',
  });

  await assert.rejects(
    () =>
      createOrder(buyerId, {
        paymentMethod: 'cash',
        items: [
          { productId: prdId, quantity: 3 },
          { productId: prdId, quantity: 2 },
        ],
      }),
    (err) => err.status === 400
  );
  assert.equal((await store.products().getById(prdId)).stock, 4);

  const okOrder = await createOrder(buyerId, {
    paymentMethod: 'cash',
    items: [
      { productId: prdId, quantity: 2 },
      { productId: prdId, quantity: 2 },
    ],
  });
  assert.equal(okOrder.items.length, 1);
  assert.equal(okOrder.items[0].quantity, 4);
  assert.equal(okOrder.total, 60000);
  assert.equal(okOrder.hppTotal, 32000);
  assert.equal(okOrder.netProfit, 28000);
  assert.equal((await store.products().getById(prdId)).stock, 0);
});

test('concurrent checkouts competing for last unit cannot oversell', async () => {
  const merchantId = 'ord_race_mrc_1';
  const prdId = 'ord_race_prd_1';

  await store.merchants().create({
    id: merchantId,
    userId: merchantId,
    businessName: 'Toko Uji Konkuren',
    city: 'Semarang',
    category: 'Kriya',
    verified: true,
  });
  await store.products().create({
    id: prdId,
    merchantId,
    name: 'Stok Terakhir',
    price: 50000,
    hpp: 25000,
    stock: 1,
    category: 'Kriya',
  });

  const results = await Promise.allSettled([
    createOrder('ord_race_buyer_1', { paymentMethod: 'cash', items: [{ productId: prdId, quantity: 1 }] }),
    createOrder('ord_race_buyer_2', { paymentMethod: 'cash', items: [{ productId: prdId, quantity: 1 }] }),
  ]);

  const fulfilled = results.filter((r) => r.status === 'fulfilled');
  const rejected = results.filter((r) => r.status === 'rejected');
  assert.equal(fulfilled.length, 1);
  assert.equal(rejected.length, 1);
  assert.equal(rejected[0].reason.status, 400);
  assert.equal((await store.products().getById(prdId)).stock, 0);

  const cashflows = await store.cashflows().find((c) => c.merchantId === merchantId);
  assert.equal(cashflows.length, 1);
});

test('concurrent cancellations restore stock only once', async () => {
  const merchantId = 'ord_cancel_race_mrc';
  const buyerId = 'ord_cancel_race_buyer';
  const prdId = 'ord_cancel_race_prd';

  await store.merchants().create({
    id: merchantId,
    userId: merchantId,
    businessName: 'Toko Uji Batal Konkuren',
    city: 'Jogja',
    category: 'Kuliner',
    verified: true,
  });
  await store.products().create({
    id: prdId,
    merchantId,
    name: 'Produk Batal Konkuren',
    price: 30000,
    hpp: 15000,
    stock: 5,
    category: 'Kuliner',
  });

  const order = await createOrder(buyerId, { paymentMethod: 'cash', items: [{ productId: prdId, quantity: 2 }] });
  assert.equal((await store.products().getById(prdId)).stock, 3);

  const [c1, c2] = await Promise.all([
    updateStatus(order.id, { id: merchantId, role: 'merchant' }, 'cancelled', 'Batal 1'),
    updateStatus(order.id, { id: merchantId, role: 'merchant' }, 'cancelled', 'Batal 2'),
  ]);

  assert.equal(c1.status, 'cancelled');
  assert.equal(c2.status, 'cancelled');
  assert.equal((await store.products().getById(prdId)).stock, 5);
});

test('QRIS expires after 5 minutes, but late webhook or Update Payment Info reconciles EXPIRED -> PAID', async () => {
  const merchantId = 'ord_qris_exp_mrc';
  const prdId = 'ord_qris_exp_prd';
  const actor = { id: merchantId, role: 'merchant' };

  await store.merchants().create({
    id: merchantId,
    userId: merchantId,
    businessName: 'Kopi Kasir Uji',
    city: 'Bandung',
    category: 'Kuliner',
    verified: true,
  });
  await store.products().create({
    id: prdId,
    merchantId,
    name: 'Es Kopi Susu',
    price: 23000,
    hpp: 11000,
    stock: 10,
    category: 'Kuliner',
  });

  const t0 = Date.parse('2026-12-10T04:00:00.000Z');

  // Skenario A: Melewati 5 menit tanpa bayar -> EXPIRED, lalu Update Payment Info menemukan pembayaran tertunda -> PAID
  const orderA = await createOrder(
    merchantId,
    { items: [{ productId: prdId, quantity: 1 }], paymentMethod: 'qris', channel: 'pos' },
    { nowMs: t0 }
  );

  const after5m = t0 + 5 * 60 * 1000 + 1000;
  const expiredCheck = await getPaymentStatus(orderA.id, actor, { nowMs: after5m });
  assert.equal(expiredCheck.order.paymentStatus, 'EXPIRED');
  assert.equal(expiredCheck.remainingSeconds, 0);

  // Belum ada pembayaran di gateway -> Update Payment Info tetap EXPIRED
  const stillExpired = await reconcileOrderPayment(orderA.id, actor, { nowMs: after5m + 2000 });
  assert.equal(stillExpired.order.paymentStatus, 'EXPIRED');

  // Gateway sedang memproses / belum pasti -> VERIFYING (tidak dianggap gagal)
  await simulateQrisEvent(orderA.id, actor, 'uncertain', { nowMs: after5m + 3000 });
  const verifyingRes = await reconcileOrderPayment(orderA.id, actor, { nowMs: after5m + 4000 });
  assert.equal(verifyingRes.order.paymentStatus, 'VERIFYING');

  // Saat masih VERIFYING, Buat QRIS Baru wajib ditolak agar tidak terjadi tagihan ganda
  await assert.rejects(
    () => regenerateOrderQris(orderA.id, actor, { nowMs: after5m + 5000 }),
    (err) => err.status === 409
  );

  // Ternyata pembayaran sudah masuk sebelum batas waktu namun webhook terlambat -> Update Payment Info melunasi!
  await simulateQrisEvent(orderA.id, actor, 'pay_delayed_webhook', { nowMs: t0 + 290_000 });
  const reconciledPaid = await reconcileOrderPayment(orderA.id, actor, { nowMs: after5m + 10_000 });
  assert.equal(reconciledPaid.order.paymentStatus, 'PAID');
  assert.equal(reconciledPaid.order.verifiedVia, 'reconciliation');
  assert.equal((await store.products().getById(prdId)).stock, 9);

  // Skenario B: QRIS sudah EXPIRED, lalu webhook valid datang terlambat -> tetap diterima sebagai PAID!
  const orderB = await createOrder(
    merchantId,
    { items: [{ productId: prdId, quantity: 2 }], paymentMethod: 'qris', channel: 'pos' },
    { nowMs: t0 }
  );
  await getPaymentStatus(orderB.id, actor, { nowMs: after5m });
  assert.equal((await store.orders().getById(orderB.id)).paymentStatus, 'EXPIRED');

  const lateWebhookOrder = await handlePaymentWebhook(
    {
      order_id: orderB.qris.gatewayOrderId,
      status_code: '200',
      gross_amount: '46000',
      transaction_status: 'settlement',
    },
    { nowMs: after5m + 15_000 }
  );
  assert.equal(lateWebhookOrder.paymentStatus, 'PAID');
  assert.equal((await store.products().getById(prdId)).stock, 7);
});

test('Buat QRIS Baru checks gateway first, regenerates 5-min QRIS when unpaid, and cancelling unpaid QRIS does not inflate stock', async () => {
  const merchantId = 'ord_qris_regen_mrc';
  const prdId = 'ord_qris_regen_prd';
  const actor = { id: merchantId, role: 'merchant' };

  await store.merchants().create({
    id: merchantId,
    userId: merchantId,
    businessName: 'Warung QRIS Regen',
    city: 'Yogyakarta',
    category: 'Kuliner',
    verified: true,
  });
  await store.products().create({
    id: prdId,
    merchantId,
    name: 'Nasi Gudeg',
    price: 30000,
    hpp: 16000,
    stock: 6,
    category: 'Kuliner',
  });

  const t0 = Date.parse('2026-12-10T05:00:00.000Z');
  const order = await createOrder(
    merchantId,
    { items: [{ productId: prdId, quantity: 1 }], paymentMethod: 'qris', channel: 'pos' },
    { nowMs: t0 }
  );
  const firstGatewayOrderId = order.qris.gatewayOrderId;

  const tExpired = t0 + 5 * 60 * 1000 + 5000;
  const regen = await regenerateOrderQris(order.id, actor, { nowMs: tExpired });
  assert.equal(regen.regenerated, true);
  assert.equal(regen.alreadyPaid, false);
  assert.equal(regen.order.paymentStatus, 'PENDING');
  assert.equal(regen.order.qris.attemptNumber, 2);
  assert.notEqual(regen.order.qris.gatewayOrderId, firstGatewayOrderId);
  assert.equal(regen.order.qrisHistory.length, 1);
  assert.equal(regen.order.qrisHistory[0].gatewayOrderId, firstGatewayOrderId);

  // Membatalkan transaksi QRIS yang belum PAID tidak boleh menambah stok melebihi stok awal (6)
  const cancelled = await updateStatus(order.id, actor, 'cancelled', 'Pembeli batal beli');
  assert.equal(cancelled.status, 'cancelled');
  assert.equal(cancelled.paymentStatus, 'CANCELLED');
  assert.equal((await store.products().getById(prdId)).stock, 6);
});

test('POS debt order deducts stock, tracks UNPAID receivables without inflating cash balance, and settles idempotently', async () => {
  const merchantId = 'ord_debt_mrc_1';
  const prdId = 'ord_debt_prd_1';
  const actor = { id: merchantId, role: 'merchant' };

  await store.merchants().create({
    id: merchantId,
    userId: merchantId,
    businessName: 'Toko Uji Hutang',
    city: 'Bandung',
    category: 'Kuliner',
    verified: true,
  });
  await store.products().create({
    id: prdId,
    merchantId,
    name: 'Kopi Susu Gula Aren',
    price: 25000,
    hpp: 10000,
    stock: 10,
    category: 'Kuliner',
  });

  // Validasi wajib nama & telepon untuk hutang
  await assert.rejects(
    () =>
      createOrder(merchantId, {
        items: [{ productId: prdId, quantity: 1 }],
        paymentMethod: 'debt',
        channel: 'pos',
        customerName: 'Budi',
        customerPhone: '123',
      }),
    (err) => err.status === 400
  );

  // Buat transaksi hutang
  const debtOrder = await createOrder(merchantId, {
    items: [{ productId: prdId, quantity: 2 }],
    paymentMethod: 'debt',
    channel: 'pos',
    customerName: 'Siti Aminah',
    customerPhone: '081234567890',
  });

  assert.equal(debtOrder.paymentMethod, 'debt');
  assert.equal(debtOrder.paymentStatus, 'UNPAID');
  assert.equal(debtOrder.stockDeducted, true);
  assert.equal(debtOrder.cashflowRecorded, false);
  assert.equal((await store.products().getById(prdId)).stock, 8);

  // Saldo kas & omzet diterima belum bertambah, piutang tercatat 50.000
  const beforeSummary = await getSummary(merchantId);
  assert.equal(beforeSummary.income, 0);
  assert.equal(beforeSummary.balance, 0);
  assert.equal(beforeSummary.outstandingReceivables, 50000);
  assert.equal(beforeSummary.unpaidDebtCount, 1);
  assert.equal(beforeSummary.debtCustomerCount, 1);

  // Pelunasan hutang mencatat cashflow satu kali
  const settled = await settleDebtOrder(debtOrder.id, actor, { settlementMethod: 'cash' });
  assert.equal(settled.paymentStatus, 'PAID');
  assert.equal(settled.status, 'completed');
  assert.equal(settled.cashflowRecorded, true);
  assert.equal(settled.debtSettlementMethod, 'cash');
  assert.ok(settled.debtSettledAt);

  // Pelunasan ganda wajib ditolak (409)
  await assert.rejects(
    () => settleDebtOrder(debtOrder.id, actor, { settlementMethod: 'cash' }),
    (err) => err.status === 409
  );

  const afterSummary = await getSummary(merchantId);
  assert.equal(afterSummary.income, 50000);
  assert.equal(afterSummary.balance, 50000);
  assert.equal(afterSummary.outstandingReceivables, 0);
  assert.equal(afterSummary.unpaidDebtCount, 0);
});
