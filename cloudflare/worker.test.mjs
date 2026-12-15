import assert from 'node:assert/strict';
import test from 'node:test';
import worker from './worker.mjs';
import { store } from '../apps/api/src/lib/store.js';
import { createOrder } from '../apps/api/src/modules/orders/orders.service.js';

const assets = {
  async fetch() {
    return new Response('static asset');
  },
};

const env = {
  ASSETS: assets,
  CLOUDFLARE_WORKERS: 'true',
  CORS_ORIGIN: 'https://karyaloka.example',
  NODE_ENV: 'production',
};

test('Worker serves the Express health and products API routes', async () => {
  const health = await worker.fetch(new Request('https://karyaloka.example/health'), env);
  assert.equal(health.status, 200);
  assert.equal((await health.json()).status, 'ok');

  const products = await worker.fetch(
    new Request('https://karyaloka.example/api/products?category=Kriya'),
    env
  );
  assert.equal(products.status, 200);
  const data = (await products.json()).data;
  assert.ok(data.length > 0);
  assert.ok(data.every((product) => product.category === 'Kriya'));
});

test('Worker serves static assets and runtime Firebase web configuration', async () => {
  const staticResponse = await worker.fetch(new Request('https://karyaloka.example/'), env);
  assert.equal(await staticResponse.text(), 'static asset');

  const firebaseEnv = {
    ...env,
    FIREBASE_WEB_API_KEY: 'public-key',
    FIREBASE_AUTH_DOMAIN: 'karyaloka.example',
    FIREBASE_PROJECT_ID: 'karyaloka',
    FIREBASE_WEB_APP_ID: 'web-app',
  };
  const configResponse = await worker.fetch(
    new Request('https://karyaloka.example/js/lib/firebase-config.js'),
    firebaseEnv
  );
  assert.equal(configResponse.status, 200);
  const firebaseConfig = await configResponse.text();
  assert.match(firebaseConfig, /"apiKey":"public-key"/);
  assert.match(firebaseConfig, /"appId":"web-app"/);
});

test('Worker serves 7-day impact analytics and collaboration list', async () => {
  const impactRes = await worker.fetch(
    new Request('https://karyaloka.example/api/cashflow/impact'),
    env
  );
  assert.equal(impactRes.status, 200);
  const impactData = (await impactRes.json()).data;
  assert.equal(impactData.dailySeries.length, 7);
  assert.ok(impactData.sectorBreakdown.length > 0);

  const collabRes = await worker.fetch(
    new Request('https://karyaloka.example/api/collaboration'),
    env
  );
  assert.equal(collabRes.status, 200);
  const collabData = (await collabRes.json()).data;
  assert.ok(collabData.length > 0);
});

test('Worker serves public merchant storefront endpoints without private cost data', async () => {
  const listRes = await worker.fetch(new Request('https://karyaloka.example/api/merchants'), env);
  assert.equal(listRes.status, 200);
  const merchants = (await listRes.json()).data;
  assert.ok(merchants.length > 0);
  assert.equal(typeof merchants[0].totalStock, 'number');

  const storeRes = await worker.fetch(
    new Request('https://karyaloka.example/api/merchants/user_merchant_01'),
    env
  );
  assert.equal(storeRes.status, 200);
  const storeData = (await storeRes.json()).data;
  assert.equal(storeData.merchant.id, 'user_merchant_01');
  assert.ok(storeData.products.length > 0);
  assert.ok(storeData.products.every((p) => !('hpp' in p) && typeof p.stock === 'number'));

  const missing = await worker.fetch(
    new Request('https://karyaloka.example/api/merchants/tidak_ada'),
    env
  );
  assert.equal(missing.status, 404);
});

test('scheduled Worker releases marketplace inventory holds after expiry', async () => {
  const merchantId = 'worker-expiry-merchant';
  await store.users().create({
    id: merchantId,
    name: 'Penjual Jadwal',
    email: 'worker-expiry@karyaloka.test',
    role: 'merchant',
    status: 'active',
  });
  await store.merchants().create({
    id: merchantId,
    userId: merchantId,
    businessName: 'Penjual Jadwal',
    city: 'Bandung',
    paymentProfile: {
      bankName: 'Bank Uji',
      accountName: 'Penjual Jadwal',
      accountNumber: '1234567890',
      whatsappNumber: '6281234567890',
    },
  });
  const product = await store.products().create({
    id: 'worker-expiry-product',
    merchantId,
    name: 'Produk Jadwal',
    price: 1_000,
    stock: 2,
    reservedStock: 0,
  });
  const order = await createOrder('worker-expiry-buyer', {
    items: [{ productId: product.id, quantity: 1 }],
  });
  await store.orders().update(order.id, {
    expiresAt: new Date(Date.now() - 1000).toISOString(),
    expiresAtEpochMs: Date.now() - 1000,
  });

  await worker.scheduled({}, env);

  assert.equal((await store.orders().getById(order.id)).paymentStatus, 'expired');
  assert.equal((await store.products().getById(product.id)).reservedStock, 0);
});
