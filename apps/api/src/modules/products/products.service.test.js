import assert from 'node:assert/strict';
import test from 'node:test';
import { initStore, store } from '../../lib/store.js';
import {
  adjustStock,
  getProduct,
  listPublicProducts,
  updateProduct,
  deleteProduct,
} from './products.service.js';
import { listPublicMerchants } from '../merchants/merchants.service.js';
import { createOrder } from '../orders/orders.service.js';

await initStore();

test('seller can only browse its own catalog and suspended sellers cannot be purchased from', async () => {
  const sellerId = 'products-service-seller-test';
  const otherSellerId = 'products-service-other-test';
  await store.users().create({
    id: sellerId,
    name: 'Penjual Uji',
    email: 'products-seller@karyaloka.test',
    role: 'merchant',
    status: 'active',
  });
  await store.users().create({
    id: otherSellerId,
    name: 'Penjual Suspend',
    email: 'products-other@karyaloka.test',
    role: 'merchant',
    status: 'suspended',
  });
  await store.merchants().create({
    id: sellerId,
    userId: sellerId,
    businessName: 'Toko Uji',
    city: 'Bandung',
  });
  await store.merchants().create({
    id: otherSellerId,
    userId: otherSellerId,
    businessName: 'Toko Suspend',
    city: 'Solo',
  });
  const ownProduct = await store.products().create({
    id: 'products-service-own-product',
    merchantId: sellerId,
    name: 'Produk Sendiri',
    price: 10_000,
    stock: 3,
  });
  const suspendedProduct = await store.products().create({
    id: 'products-service-suspended-product',
    merchantId: otherSellerId,
    name: 'Produk Suspend',
    price: 10_000,
    stock: 3,
  });

  const ownCatalog = await listPublicProducts({ limit: 100 }, { id: sellerId, role: 'merchant' });
  assert.ok(ownCatalog.some((product) => product.id === ownProduct.id));
  assert.ok(ownCatalog.every((product) => product.merchantId === sellerId));
  await assert.rejects(
    () => getProduct(suspendedProduct.id, { id: sellerId, role: 'merchant' }),
    (error) => error.status === 403
  );

  const publicProduct = (await listPublicProducts({ limit: 100 })).find(
    (product) => product.id === suspendedProduct.id
  );
  assert.equal(publicProduct.purchasable, false);
  await assert.rejects(
    () => listPublicMerchants({}, { id: sellerId, role: 'merchant' }),
    (error) => error.status === 403
  );
});

test('seller stock edits and deletion cannot invalidate an active reservation', async () => {
  const sellerId = 'products-service-hold-seller';
  await store.users().create({
    id: sellerId,
    name: 'Penjual Stok',
    email: 'products-hold@karyaloka.test',
    role: 'merchant',
    status: 'active',
  });
  await store.merchants().create({
    id: sellerId,
    userId: sellerId,
    businessName: 'Toko Penjual Stok',
    city: 'Bandung',
    paymentProfile: {
      bankName: 'Bank Uji',
      accountName: 'Toko Penjual Stok',
      accountNumber: '1234567890',
      whatsappNumber: '6281234567890',
    },
  });
  const product = await store.products().create({
    id: 'products-service-held-product',
    merchantId: sellerId,
    name: 'Produk Hold',
    price: 10_000,
    stock: 5,
    reservedStock: 0,
  });
  await createOrder('products-service-hold-buyer', {
    items: [{ productId: product.id, quantity: 3 }],
  });

  await assert.rejects(
    () => updateProduct(product.id, sellerId, { stock: 2 }),
    (error) => error.status === 409
  );
  await assert.rejects(
    () => deleteProduct(product.id, sellerId),
    (error) => error.status === 409
  );
  const unchanged = await store.products().getById(product.id);
  assert.equal(unchanged.stock, 5);
  assert.equal(unchanged.reservedStock, 3);
});

test('public product listing supports offset pagination', async () => {
  const merchantId = 'products-service-pagination-seller';
  const products = await Promise.all(
    ['Satu', 'Dua', 'Tiga'].map((name, index) =>
      store.products().create({
        id: `products-service-pagination-${index}`,
        merchantId,
        name: `Produk ${name}`,
        price: 10_000,
        stock: 1,
      })
    )
  );

  const page = await listPublicProducts({ limit: 1, offset: 1, merchantId });
  const expected = products[1];
  assert.ok(page.some((product) => product.id === expected.id));
  assert.equal(page.length, 1);
});

test('stock adjustment rejects fractional and unsafe deltas without changing stock', async () => {
  const merchantId = 'products-service-integer-stock';
  const product = await store.products().create({
    id: 'products-service-integer-stock-product',
    merchantId,
    name: 'Produk Stok Bulat',
    price: 10_000,
    stock: 10,
    reservedStock: 0,
  });

  await assert.rejects(
    () => adjustStock(product.id, merchantId, 0.5),
    (error) => error.status === 400
  );
  await assert.rejects(
    () => adjustStock(product.id, merchantId, Number.MAX_SAFE_INTEGER),
    (error) => error.status === 400
  );
  assert.equal((await store.products().getById(product.id)).stock, 10);

  const updated = await adjustStock(product.id, merchantId, 2);
  assert.equal(updated.stock, 12);
});
