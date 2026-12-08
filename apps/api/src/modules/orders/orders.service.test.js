import assert from 'node:assert/strict';
import { nanoid } from 'nanoid';
import test from 'node:test';
import { initStore, store } from '../../lib/store.js';
import { createOrder, createPosOrder } from './orders.service.js';
import { createPosOrderSchema } from './orders.schema.js';

await initStore();

async function createMerchantWithProduct({ stock = 5, merchantId = `pos-${nanoid(8)}` } = {}) {
  await store.merchants().create({
    id: merchantId,
    userId: merchantId,
    businessName: 'Kasir Test',
    city: 'Bandung',
  });
  const product = await store.products().create({
    id: `product-${nanoid(8)}`,
    merchantId,
    name: 'Produk Tes',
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
  assert.equal(updatedProduct.stock, 2);
  assert.equal(cashflows.length, 1);
  assert.equal(cashflows[0].category, 'penjualan_pos');
  assert.equal(cashflows[0].paymentMethod, 'qris');
  assert.equal(cashflows[0].amount, order.total);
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
  assert.equal((await store.cashflows().getAll()).length, beforeCashflows);
  assert.equal(order.merchantId, merchantId);
});
