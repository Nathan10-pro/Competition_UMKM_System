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
  assert.equal((await store.products().getById(productId)).stock, 7);

  const cashflows = await store.cashflows().find((c) => c.orderId === order.id);
  assert.equal(cashflows.length, 1);
  assert.equal(cashflows[0].paymentMethod, 'qris');
  assert.equal(cashflows[0].hppTotal, 36000);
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
