import assert from 'node:assert/strict';
import test from 'node:test';
import { initStore, store } from '../../lib/store.js';
import {
  getPublicMerchantStore,
  listPublicMerchants,
  toPublicMerchant,
  updatePaymentProfile,
} from './merchants.service.js';

await initStore();

test('listPublicMerchants returns storefront stats and supports filtering', async () => {
  const all = await listPublicMerchants();
  assert.ok(all.length > 0);

  const siti = all.find((m) => m.id === 'user_merchant_01');
  assert.ok(siti);
  assert.ok(siti.productCount >= 1);
  assert.ok(siti.totalStock > 0);
  assert.equal(Array.isArray(siti.categories), true);

  const filtered = await listPublicMerchants({ q: 'singkong' });
  assert.equal(filtered.some((m) => m.id === 'user_merchant_01'), true);
  assert.equal(filtered.every((m) => !('hpp' in m)), true);
});

test('getPublicMerchantStore returns products with stock but without hpp', async () => {
  const result = await getPublicMerchantStore('user_merchant_01');
  assert.equal(result.merchant.id, 'user_merchant_01');
  assert.ok(result.products.length > 0);
  for (const p of result.products) {
    assert.equal(typeof p.stock, 'number');
    assert.equal('hpp' in p, false);
    assert.equal('hppCost' in p, false);
  }
  assert.equal(Array.isArray(result.collaborations), true);
});

test('getPublicMerchantStore throws 404 for unknown store', async () => {
  await assert.rejects(
    () => getPublicMerchantStore('toko_tidak_ada'),
    (err) => err.status === 404
  );
});

test('seller payment profile normalizes WhatsApp numbers and stays out of public storefront data', async () => {
  const merchantId = 'merchant-private-payment-test';
  await store.merchants().create({
    id: merchantId,
    userId: merchantId,
    businessName: 'Toko Privat',
    city: 'Bandung',
  });

  const updated = await updatePaymentProfile(merchantId, {
    bankName: 'Bank Uji',
    accountName: 'Pemilik Toko',
    accountNumber: '1234567890',
    whatsappNumber: '+6281234567890',
  });

  assert.equal(updated.paymentProfile.whatsappNumber, '6281234567890');
  assert.equal('paymentProfile' in toPublicMerchant(updated), false);
});
