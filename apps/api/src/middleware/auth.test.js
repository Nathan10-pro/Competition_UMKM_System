import assert from 'node:assert/strict';
import test from 'node:test';
import { initStore, store } from '../lib/store.js';
import { createAuthenticate, createOptionalAuth } from './auth.js';

await initStore();

test('authenticate accepts newly created user without email verification', async () => {
  const uid = 'auth_unverified_user_1';
  await store.users().create({
    id: uid,
    name: 'Pengguna Baru',
    email: 'baru@karyaloka.test',
    role: 'buyer',
  });

  const authenticate = createAuthenticate(async () => ({
    uid,
    email: 'baru@karyaloka.test',
    emailVerified: false,
    name: 'Pengguna Baru',
  }));

  const req = { headers: { authorization: 'Bearer dummy-token' } };
  let nextErr = null;
  await authenticate(req, {}, (err) => {
    nextErr = err || null;
  });

  assert.equal(nextErr, null);
  assert.equal(req.firebaseUser.emailVerified, false);
  assert.equal(req.user.id, uid);
  assert.equal(req.user.role, 'buyer');
});

test('optionalAuth attaches user profile even when emailVerified is false', async () => {
  const uid = 'auth_unverified_merchant_1';
  await store.users().create({
    id: uid,
    name: 'UMKM Baru',
    email: 'umkmbaru@karyaloka.test',
    role: 'merchant',
  });

  const optionalAuth = createOptionalAuth(async () => ({
    uid,
    email: 'umkmbaru@karyaloka.test',
    emailVerified: false,
    name: 'UMKM Baru',
  }));

  const req = { headers: { authorization: 'Bearer dummy-token' } };
  let nextErr = null;
  await optionalAuth(req, {}, (err) => {
    nextErr = err || null;
  });

  assert.equal(nextErr, null);
  assert.equal(req.user.id, uid);
  assert.equal(req.user.role, 'merchant');
});
