import assert from 'node:assert/strict';
import test from 'node:test';
import { initStore, store } from '../lib/store.js';
import { createAuthenticate, createOptionalAuth, requireRole } from './auth.js';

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

test('requireRole enforces RBAC across buyer, merchant, and curator roles', () => {
  function mockRes() {
    return {
      statusCode: 200,
      body: null,
      status(code) {
        this.statusCode = code;
        return this;
      },
      json(payload) {
        this.body = payload;
        return this;
      },
    };
  }

  const guard = requireRole('merchant', 'curator');

  const unauthRes = mockRes();
  let unauthNext = false;
  guard({}, unauthRes, () => {
    unauthNext = true;
  });
  assert.equal(unauthNext, false);
  assert.equal(unauthRes.statusCode, 401);

  const buyerRes = mockRes();
  let buyerNext = false;
  guard({ user: { id: 'b1', role: 'buyer' } }, buyerRes, () => {
    buyerNext = true;
  });
  assert.equal(buyerNext, false);
  assert.equal(buyerRes.statusCode, 403);

  for (const allowedRole of ['merchant', 'curator']) {
    const res = mockRes();
    let called = false;
    guard({ user: { id: 'u1', role: allowedRole } }, res, () => {
      called = true;
    });
    assert.equal(called, true);
    assert.equal(res.statusCode, 200);
  }
});
