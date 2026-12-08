import assert from 'node:assert/strict';
import test from 'node:test';
import { createProductSchema } from './products.schema.js';

const baseProduct = {
  name: 'Keripik Singkong Uji',
  price: 20000,
  stock: 10,
  category: 'Kuliner',
};

test('product schema accepts empty, https URL, and local sample image paths', () => {
  assert.equal(createProductSchema.safeParse({ ...baseProduct, imageUrl: '' }).success, true);
  assert.equal(
    createProductSchema.safeParse({
      ...baseProduct,
      imageUrl: 'https://images.example.com/keripik.jpg',
    }).success,
    true
  );
  assert.equal(
    createProductSchema.safeParse({
      ...baseProduct,
      imageUrl: '/assets/samples/kuliner.svg',
    }).success,
    true
  );
});

test('product schema rejects javascript: and malformed imageUrl values', () => {
  assert.equal(
    createProductSchema.safeParse({
      ...baseProduct,
      imageUrl: 'javascript:alert(1)',
    }).success,
    false
  );
  assert.equal(
    createProductSchema.safeParse({
      ...baseProduct,
      imageUrl: 'not-a-valid-url',
    }).success,
    false
  );
  assert.equal(
    createProductSchema.safeParse({
      ...baseProduct,
      imageUrl: '/assets/samples/../secret.svg',
    }).success,
    false
  );
});
