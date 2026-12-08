import assert from 'node:assert/strict';
import test from 'node:test';
import { initStore, store } from '../../lib/store.js';
import { createOrder, updateStatus } from './orders.service.js';

await initStore();

test('POS QRIS order deducts stock and records paymentMethod + hppTotal in cashflow', async () => {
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

  const order = await createOrder(buyerId, {
    items: [{ productId, quantity: 3 }],
    paymentMethod: 'qris',
    channel: 'pos',
    customerName: 'Walk-in',
    note: 'Kasir Mini',
  });

  assert.equal(order.paymentMethod, 'qris');
  assert.equal(order.channel, 'pos');
  assert.equal(order.total, 75000);
  assert.equal(order.hppTotal, 36000);
  assert.equal(order.netProfit, 39000);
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
