import assert from 'node:assert/strict';
import test from 'node:test';
import { initStore, store } from '../lib/store.js';
import { createAuthenticate, createOptionalAuth, requireRole } from './auth.js';

function runRoleGuard(role, allowedRoles) {
  const req = role ? { user: { role } } : {};
  const res = {
    statusCode: 200,
    status(statusCode) {
      this.statusCode = statusCode;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    },
  };
  let nextCalled = false;

  requireRole(...allowedRoles)(req, res, () => {
    nextCalled = true;
  });
  return { res, nextCalled };
}

test('role guard authorizes each intended role and rejects other roles', () => {
  for (const role of ['buyer', 'merchant', 'curator']) {
    const result = runRoleGuard(role, [role]);
    assert.equal(result.nextCalled, true);
  }

  const denied = runRoleGuard('buyer', ['curator']);
  assert.equal(denied.nextCalled, false);
  assert.equal(denied.res.statusCode, 403);

  const unauthenticated = runRoleGuard(null, ['curator']);
  assert.equal(unauthenticated.nextCalled, false);
  assert.equal(unauthenticated.res.statusCode, 401);
});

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
