import assert from 'node:assert/strict';
import test from 'node:test';
import { registerSchema } from './auth.schema.js';
import { register } from './auth.service.js';
import { store } from '../../lib/store.js';

test('registration binds the profile to Firebase identity and prevents public curator signup', async () => {
  const parsed = registerSchema.safeParse({ name: 'Pembeli Uji', role: 'buyer' });
  assert.equal(parsed.success, true);

  const curator = registerSchema.safeParse({ name: 'Kurator Uji', role: 'curator' });
  assert.equal(curator.success, false);

  const created = await register(
    { uid: 'auth-test-buyer', email: 'Buyer@Example.test' },
    parsed.data
  );

  assert.equal(created.user.id, 'auth-test-buyer');
  assert.equal(created.user.email, 'buyer@example.test');
  assert.equal(created.user.role, 'buyer');
  assert.equal('password' in created.user, false);
  assert.equal((await store.users().getById('auth-test-buyer')).password, undefined);
});

test('merchant registration creates its business profile', async () => {
  const parsed = registerSchema.safeParse({
    name: 'Merchant Uji',
    role: 'merchant',
    businessName: 'Usaha Uji',
    city: 'Bandung',
  });
  assert.equal(parsed.success, true);

  await register({ uid: 'auth-test-merchant', email: 'merchant@example.test' }, parsed.data);
  const merchant = await store.merchants().getById('auth-test-merchant');

  assert.equal(merchant.businessName, 'Usaha Uji');
  assert.equal(merchant.userId, 'auth-test-merchant');
});

test('registration rejects unknown fields and incomplete merchant profiles', () => {
  const withPassword = registerSchema.safeParse({
    name: 'Pembeli Uji',
    role: 'buyer',
    password: 'should-not-be-sent',
  });
  const incompleteMerchant = registerSchema.safeParse({
    name: 'Merchant Uji',
    role: 'merchant',
  });

  assert.equal(withPassword.success, false);
  assert.equal(incompleteMerchant.success, false);
});

test('public registration cannot create a curator profile', async () => {
  const parsed = registerSchema.safeParse({ name: 'Curator Uji', role: 'curator' });
  assert.equal(parsed.success, false);

  await assert.rejects(
    register(
      { uid: 'auth-test-curator-public', email: 'curator-public@example.test' },
      { name: 'Curator Uji', role: 'curator' }
    ),
    /role|invalid/i
  );
  assert.equal(await store.users().getById('auth-test-curator-public'), null);
});
