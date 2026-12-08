import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import test from 'node:test';
import { commitFirestoreRestPosSale, firestoreRestCollection } from './firestore-rest.js';

test('Firestore REST collection encodes documents and reads Firestore values', async () => {
  const { privateKey } = generateKeyPairSync('rsa', {
    modulusLength: 2048,
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    publicKeyEncoding: { type: 'spki', format: 'pem' },
  });
  const oldEnv = {
    projectId: process.env.FIREBASE_PROJECT_ID,
    clientEmail: process.env.FIREBASE_CLIENT_EMAIL,
    privateKey: process.env.FIREBASE_PRIVATE_KEY,
  };
  const originalFetch = globalThis.fetch;
  const calls = [];
  process.env.FIREBASE_PROJECT_ID = 'test-project';
  process.env.FIREBASE_CLIENT_EMAIL = 'test@example.iam.gserviceaccount.com';
  process.env.FIREBASE_PRIVATE_KEY = privateKey;
  globalThis.fetch = async (input, init = {}) => {
    const url = String(input);
    calls.push({ url, init });
    if (url === 'https://oauth2.googleapis.com/token') {
      return new Response('{"access_token":"test-access-token","expires_in":3600}');
    }
    if (url.endsWith(':commit')) return new Response('{}');
    if (init.method === 'PATCH') return new Response('{}');
    if (url.endsWith('/products/product-1')) {
      return new Response(
        JSON.stringify({
          name: 'projects/test-project/databases/(default)/documents/products/product-1',
          updateTime: '2026-12-08T03:00:00.000000Z',
          fields: {
            name: { stringValue: 'Anyaman bambu' },
            price: { integerValue: '135000' },
            available: { booleanValue: true },
            tags: { arrayValue: { values: [{ stringValue: 'lokal' }] } },
          },
        })
      );
    }
    return new Response(
      JSON.stringify({
        documents: [
          {
            name: 'projects/test-project/databases/(default)/documents/products/product-1',
            fields: {
              name: { stringValue: 'Anyaman bambu' },
              price: { integerValue: '135000' },
              available: { booleanValue: true },
              tags: { arrayValue: { values: [{ stringValue: 'lokal' }] } },
            },
          },
        ],
      })
    );
  };

  try {
    const products = firestoreRestCollection('products');
    assert.deepEqual(await products.getById('product-1'), {
      id: 'product-1',
      name: 'Anyaman bambu',
      price: 135000,
      available: true,
      tags: ['lokal'],
    });

    const snapshot = await products.getByIdWithVersion('product-1');
    assert.equal(snapshot.updateTime, '2026-12-08T03:00:00.000000Z');

    const updated = await products.update('product-1', { stock: 9 });
    assert.equal(updated.name, 'Anyaman bambu');
    assert.equal(updated.stock, 9);

    await products.create({ id: 'product-2', name: 'Batik', price: 185000 });
    const write = calls.find(
      ({ init }) => init.method === 'PATCH' && JSON.parse(init.body).fields.price?.integerValue === '185000'
    );
    assert.equal(write.init.headers.Authorization, 'Bearer test-access-token');
    assert.equal(JSON.parse(write.init.body).fields.price.integerValue, '185000');
    assert.ok(calls.some(({ url }) => url === 'https://oauth2.googleapis.com/token'));

    await commitFirestoreRestPosSale({
      stockUpdates: [{
        id: 'product-1',
        stock: 3,
        updatedAt: '2026-12-08T03:01:00.000Z',
        expectedUpdateTime: snapshot.updateTime,
      }],
      order: { collection: 'orders', data: { id: 'pos_order', total: 25000 } },
      cashflows: [{
        collection: 'cashflows',
        data: { id: 'pos_cashflow', orderId: 'pos_order', amount: 25000 },
      }],
    });
    const commit = calls.find(({ url }) => url.endsWith(':commit'));
    const writes = JSON.parse(commit.init.body).writes;
    assert.equal(writes.length, 3);
    assert.equal(writes[0].currentDocument.updateTime, snapshot.updateTime);
    assert.equal(writes[0].update.fields.stock.integerValue, '3');
    assert.deepEqual(writes[1].currentDocument, { exists: false });
  } finally {
    globalThis.fetch = originalFetch;
    if (oldEnv.projectId === undefined) delete process.env.FIREBASE_PROJECT_ID;
    else process.env.FIREBASE_PROJECT_ID = oldEnv.projectId;
    if (oldEnv.clientEmail === undefined) delete process.env.FIREBASE_CLIENT_EMAIL;
    else process.env.FIREBASE_CLIENT_EMAIL = oldEnv.clientEmail;
    if (oldEnv.privateKey === undefined) delete process.env.FIREBASE_PRIVATE_KEY;
    else process.env.FIREBASE_PRIVATE_KEY = oldEnv.privateKey;
  }
});
