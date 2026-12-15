import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { addToCart, getCart, saveCart, updateQty } from './cart.js';

beforeEach(() => {
  const entries = new Map();
  globalThis.localStorage = {
    getItem: (key) => entries.get(key) ?? null,
    setItem: (key, value) => entries.set(key, String(value)),
    removeItem: (key) => entries.delete(key),
  };
});

test('adding a product cannot exceed its available stock across repeated additions', () => {
  const product = { id: 'product-1', name: 'Produk', price: 1000, stock: 5 };

  assert.equal(addToCart(product, 3), true);
  assert.equal(addToCart(product, 3), false);
  assert.equal(getCart()[0].quantity, 3);
  assert.equal(addToCart(product, 2), true);
  assert.equal(addToCart(product, 1), false);
  assert.equal(getCart()[0].quantity, 5);
});

test('cart quantity updates are capped by the stock snapshot', () => {
  const product = { id: 'product-2', name: 'Produk', price: 1000, stock: 5 };

  assert.equal(addToCart(product, 3), true);
  updateQty(product.id, 6);
  assert.equal(getCart()[0].quantity, 3);
  updateQty(product.id, 5);
  assert.equal(getCart()[0].quantity, 5);
  updateQty(product.id, 2);
  assert.equal(getCart()[0].quantity, 2);
});

test('adding to an old overstocked cart clamps the saved quantity', () => {
  saveCart([
    {
      productId: 'product-3',
      name: 'Produk',
      price: 1000,
      quantity: 8,
      merchantId: 'merchant-1',
    },
  ]);
  const product = { id: 'product-3', name: 'Produk', price: 1000, stock: 5 };

  assert.equal(addToCart(product), false);
  assert.equal(getCart()[0].quantity, 5);
  assert.equal(getCart()[0].stock, 5);
});
