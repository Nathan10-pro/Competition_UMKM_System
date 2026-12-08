import assert from 'node:assert/strict';
import { nanoid } from 'nanoid';
import test from 'node:test';
import { initStore, store } from '../../lib/store.js';
import {
  confirmMarketplacePayment,
  createOrder,
  createPosOrder,
  expirePendingOrders,
  updateStatus,
} from './orders.service.js';
import { createPosOrderSchema } from './orders.schema.js';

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
