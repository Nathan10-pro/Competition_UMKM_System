import assert from 'node:assert/strict';
import test from 'node:test';
import { initStore, store } from '../../lib/store.js';
import {
  createOrder,
  getPaymentStatus,
  handlePaymentWebhook,
  reconcileOrderPayment,
  regenerateOrderQris,
  settleDebtOrder,
  simulateQrisEvent,
  updateStatus,
} from './orders.service.js';
import { getSummary } from '../cashflow/cashflow.service.js';

await initStore();

test('POS Dynamic QRIS starts PENDING (5-min expiry) and settles PAID idempotently on webhook', async () => {
  const merchantId = 'ord_test_mrc_1';
  const buyerId = 'ord_test_buyer_1';
  const productId = 'ord_test_prd_1';

  await store.merchants().create({
    id: merchantId,
    userId: merchantId,
    businessName: 'Toko Uji Kasir',
    city: 'Solo',
    category: 'Kuliner',
    verified: true,
  });
  await store.products().create({
    id: productId,
    merchantId,
    name: 'Teh Rempah Uji',
    price: 25000,
    hpp: 12000,
    stock: 10,
    category: 'Kuliner',
  });

  const t0 = Date.parse('2026-12-10T03:00:00.000Z');
  const order = await createOrder(
    merchantId,
    {
      items: [{ productId, quantity: 3 }],
      paymentMethod: 'qris',
      channel: 'pos',
      customerName: 'Walk-in',
      note: 'Kasir Mini',
    },
    { nowMs: t0 }
  );

  assert.equal(order.paymentMethod, 'qris');
  assert.equal(order.channel, 'pos');
  assert.equal(order.paymentStatus, 'PENDING');
  assert.equal(order.stockDeducted, false);
  assert.equal(order.qris.durationSeconds, 300);
  assert.equal(Date.parse(order.qris.expiresAt) - t0, 5 * 60 * 1000);
  // Sebelum PAID, stok belum dipotong dan cashflow belum dicatat
  assert.equal((await store.products().getById(productId)).stock, 10);
  assert.equal((await store.cashflows().find((c) => c.orderId === order.id)).length, 0);

  // Webhook masuk -> otomatis PAID, stok berkurang sekali, cashflow tercatat sekali
  const [settled1, settled2] = await Promise.all([
    handlePaymentWebhook(
      {
        order_id: order.qris.gatewayOrderId,
        status_code: '200',
        gross_amount: '75000',
        transaction_status: 'settlement',
      },
      { nowMs: t0 + 45_000 }
    ),
    handlePaymentWebhook(
      {
        order_id: order.qris.gatewayOrderId,
        status_code: '200',
        gross_amount: '75000',
        transaction_status: 'settlement',
      },
      { nowMs: t0 + 46_000 }
    ),
  ]);

  assert.equal(settled1.paymentStatus, 'PAID');
  assert.equal(settled2.paymentStatus, 'PAID');
  assert.equal(settled1.status, 'completed');
  assert.equal(settled1.total, 75000);
  assert.equal(settled1.hppTotal, 36000);
  assert.equal(settled1.netProfit, 39000);
  assert.equal((await store.products().getById(productId)).stock, 7);

  const cashflows = await store.cashflows().find((c) => c.orderId === order.id);
  assert.equal(cashflows.length, 1);
  assert.equal(cashflows[0].paymentMethod, 'qris');
  assert.equal(cashflows[0].hppTotal, 36000);
  assert.equal(cashflows[0].netProfit, 39000);
  assert.equal(cashflows[0].voided, false);
});

test('cancelling an order restores stock once, voids cashflow, and blocks reactivation', async () => {
  const merchantId = 'ord_test_mrc_2';
  const buyerId = 'ord_test_buyer_2';
  const otherMerchantId = 'ord_test_mrc_other';
  const productId = 'ord_test_prd_2';

  await store.merchants().create({
    id: merchantId,
    userId: merchantId,
    businessName: 'Toko Uji Batal',
    city: 'Bandung',
    category: 'Kriya',
    verified: true,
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

  const order = await createOrder(buyerId, {
    items: [{ productId, quantity: 2 }],
    paymentMethod: 'cash',
    channel: 'marketplace',
  });
  assert.equal((await store.products().getById(productId)).stock, 6);

  await assert.rejects(
    () => updateStatus(order.id, { id: otherMerchantId, role: 'merchant' }, 'cancelled'),
    (err) => err.status === 403
  );

  const cancelled = await updateStatus(
    order.id,
    { id: merchantId, role: 'merchant' },
    'cancelled',
    'Pembeli retur'
  );
  assert.equal(cancelled.status, 'cancelled');
  assert.equal(cancelled.stockRestored, true);
  assert.equal(cancelled.cashflowReversed, true);
  assert.equal((await store.products().getById(productId)).stock, 8);

  const voidedFlows = await store.cashflows().find((c) => c.orderId === order.id);
  assert.equal(voidedFlows[0].voided, true);

  // Idempotent repeat cancel does not inflate stock
  const cancelledAgain = await updateStatus(
    order.id,
    { id: merchantId, role: 'merchant' },
    'cancelled'
  );
  assert.equal(cancelledAgain.status, 'cancelled');
  assert.equal((await store.products().getById(productId)).stock, 8);

  // Reactivating a cancelled order throws 400
  await assert.rejects(
    () => updateStatus(order.id, { id: merchantId, role: 'merchant' }, 'completed'),
    (err) => err.status === 400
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
        items: [
          { productId: prdId, quantity: 3 },
          { productId: prdId, quantity: 2 },
        ],
      }),
    (err) => err.status === 400
  );
  assert.equal((await store.products().getById(prdId)).stock, 4);

  const okOrder = await createOrder(buyerId, {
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
    createOrder('ord_race_buyer_1', { items: [{ productId: prdId, quantity: 1 }] }),
    createOrder('ord_race_buyer_2', { items: [{ productId: prdId, quantity: 1 }] }),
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

  const order = await createOrder(buyerId, { items: [{ productId: prdId, quantity: 2 }] });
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
