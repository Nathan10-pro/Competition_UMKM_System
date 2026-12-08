import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import test from 'node:test';
import { firestoreRestCollection, runFirestoreRestTransaction } from './firestore-rest.js';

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
    if (init.method === 'PATCH') return new Response('{}');
    if (url.endsWith('/products/product-1')) {
      return new Response(
        JSON.stringify({
          name: 'projects/test-project/databases/(default)/documents/products/product-1',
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

    await products.create({ id: 'product-2', name: 'Batik', price: 185000 });
    const write = calls.find(({ init }) => init.method === 'PATCH');
    assert.equal(write.init.headers.Authorization, 'Bearer test-access-token');
    assert.equal(JSON.parse(write.init.body).fields.price.integerValue, '185000');
    assert.ok(calls.some(({ url }) => url === 'https://oauth2.googleapis.com/token'));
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
