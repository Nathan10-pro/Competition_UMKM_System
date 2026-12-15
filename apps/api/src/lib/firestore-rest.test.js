import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import test from 'node:test';
import {
  commitFirestoreRestMarketplacePayment,
  commitFirestoreRestMarketplaceRelease,
  commitFirestoreRestMarketplaceReservation,
  commitFirestoreRestPosSale,
  commitFirestoreRestProductDelete,
  commitFirestoreRestProductUpdate,
  firestoreRestCollection,
  runFirestoreRestTransaction,
} from './firestore-rest.js';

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

    await commitFirestoreRestMarketplaceReservation({
      reservations: [{
        id: 'product-1',
        quantity: 2,
        expectedReservedStock: 1,
        updatedAt: '2026-12-08T03:02:00.000Z',
        expectedUpdateTime: snapshot.updateTime,
      }],
      order: { collection: 'orders', data: { id: 'online_order', paymentStatus: 'pending' } },
    });
    const reservationWrites = JSON.parse(
      calls.filter(({ url }) => url.endsWith(':commit')).at(-1).init.body
    ).writes;
    assert.equal(reservationWrites[0].update.fields.reservedStock.integerValue, '3');
    assert.equal(reservationWrites[0].currentDocument.updateTime, snapshot.updateTime);

    await commitFirestoreRestMarketplacePayment({
      order: {
        id: 'online_order',
        expectedUpdateTime: snapshot.updateTime,
        data: { paymentStatus: 'paid', updatedAt: '2026-12-08T03:03:00.000Z' },
      },
      stockUpdates: [{
        id: 'product-1',
        quantity: 2,
        expectedStock: 9,
        expectedReservedStock: 3,
        expectedUpdateTime: snapshot.updateTime,
      }],
      cashflows: [{ collection: 'cashflows', data: { id: 'online_cashflow', amount: 5000 } }],
    });
    const paymentWrites = JSON.parse(
      calls.filter(({ url }) => url.endsWith(':commit')).at(-1).init.body
    ).writes;
    assert.equal(paymentWrites.length, 3);
    assert.equal(paymentWrites[0].update.fields.stock.integerValue, '7');
    assert.equal(paymentWrites[0].update.fields.reservedStock.integerValue, '1');
    assert.equal(paymentWrites[1].currentDocument.updateTime, snapshot.updateTime);
    assert.deepEqual(paymentWrites[2].currentDocument, { exists: false });

    await commitFirestoreRestMarketplaceRelease({
      order: {
        id: 'online_order',
        expectedUpdateTime: snapshot.updateTime,
        data: { paymentStatus: 'cancelled', updatedAt: '2026-12-08T03:04:00.000Z' },
      },
      reservations: [{
        id: 'product-1',
        quantity: 2,
        expectedReservedStock: 3,
        expectedUpdateTime: snapshot.updateTime,
      }],
    });
    const releaseWrites = JSON.parse(
      calls.filter(({ url }) => url.endsWith(':commit')).at(-1).init.body
    ).writes;
    assert.equal(releaseWrites[0].update.fields.reservedStock.integerValue, '1');

    await commitFirestoreRestProductUpdate({
      id: 'product-1',
      patch: { stock: 5, updatedAt: '2026-12-08T03:05:00.000Z' },
      expectedUpdateTime: snapshot.updateTime,
    });
    await commitFirestoreRestProductDelete({
      id: 'product-1',
      expectedUpdateTime: snapshot.updateTime,
    });
    const finalWrites = JSON.parse(
      calls.filter(({ url }) => url.endsWith(':commit')).at(-1).init.body
    ).writes;
    assert.equal(finalWrites[0].delete.endsWith('/products/product-1'), true);
    assert.equal(finalWrites[0].currentDocument.updateTime, snapshot.updateTime);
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

test('runFirestoreRestTransaction commits preconditions, retries 409, and rolls back on AppError', async () => {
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
  process.env.FIREBASE_PROJECT_ID = 'test-tx-project';
  process.env.FIREBASE_CLIENT_EMAIL = 'tx-test@example.iam.gserviceaccount.com';
  process.env.FIREBASE_PRIVATE_KEY = privateKey;

  let commitAttempts = 0;
  let rollbackCalls = 0;
  let commitPayload = null;

  globalThis.fetch = async (input, init = {}) => {
    const url = String(input);
    if (url === 'https://oauth2.googleapis.com/token') {
      return new Response('{"access_token":"tx-access-token","expires_in":3600}');
    }
    if (url.endsWith(':beginTransaction')) {
      return new Response(JSON.stringify({ transaction: 'tx-123' }));
    }
    if (url.includes('/products/p1?transaction=')) {
      return new Response(
        JSON.stringify({
          name: 'projects/test-tx-project/databases/(default)/documents/products/p1',
          fields: { name: { stringValue: 'Keripik' }, stock: { integerValue: '5' } },
        })
      );
    }
    if (url.endsWith(':commit')) {
      commitAttempts++;
      commitPayload = JSON.parse(init.body);
      if (commitAttempts === 1) {
        return new Response('{"error":"conflict"}', { status: 409 });
      }
      return new Response('{}');
    }
    if (url.endsWith(':rollback')) {
      rollbackCalls++;
      return new Response('{}');
    }
    return new Response('{}', { status: 404 });
  };

  try {
    const out = await runFirestoreRestTransaction(async (tx) => {
      const prod = await tx.get('products', 'p1');
      tx.update('products', 'p1', { stock: prod.stock - 2 });
      const ord = tx.create('orders', { id: 'o1', total: 20000 });
      return ord;
    });

    assert.equal(out.id, 'o1');
    assert.equal(commitAttempts, 2);
    assert.equal(commitPayload.transaction, 'tx-123');
    assert.equal(commitPayload.writes.length, 2);
    assert.deepEqual(commitPayload.writes[0].currentDocument, { exists: true });
    assert.deepEqual(commitPayload.writes[1].currentDocument, { exists: false });

    const commitCountBeforeErr = commitAttempts;
    const appErr = new Error('Stok tidak cukup');
    appErr.name = 'AppError';
    appErr.status = 400;

    await assert.rejects(
      () =>
        runFirestoreRestTransaction(async (tx) => {
          await tx.get('products', 'p1');
          throw appErr;
        }),
      (err) => err.status === 400
    );

    assert.equal(rollbackCalls, 1);
    assert.equal(commitAttempts, commitCountBeforeErr);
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
