import assert from 'node:assert/strict';
import test from 'node:test';
import { paymentProfileSchema } from './merchants.schema.js';

test('payment profile accepts local Indonesian or international WhatsApp numbers', () => {
  const valid = paymentProfileSchema.parse({
    bankName: 'Bank Uji',
    accountName: 'Pemilik Toko',
    accountNumber: '1234567890',
    whatsappNumber: '6281234567890',
  });
  assert.equal(valid.whatsappNumber, '6281234567890');

  const local = paymentProfileSchema.parse({
      bankName: 'Bank Uji',
      accountName: 'Pemilik Toko',
      accountNumber: '1234567890',
      whatsappNumber: '081234567890',
  });
  assert.equal(local.whatsappNumber, '081234567890');
});
