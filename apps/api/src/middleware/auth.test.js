import assert from 'node:assert/strict';
import test from 'node:test';
import { initStore, store } from '../lib/store.js';
import { createAuthenticate, createOptionalAuth, requireActive, requireRole } from './auth.js';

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
  for (const role of ['buyer', 'merchant', 'admin']) {
    const result = runRoleGuard(role, [role]);
    assert.equal(result.nextCalled, true);
  }

  const denied = runRoleGuard('buyer', ['admin']);
  assert.equal(denied.nextCalled, false);
  assert.equal(denied.res.statusCode, 403);

  const unauthenticated = runRoleGuard(null, ['admin']);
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

test('active guard blocks suspended activity and auto-reactivates after seven days', async () => {
  const uid = 'auth_suspended_user_1';
  const endsAt = new Date(Date.now() + 60_000).toISOString();
  await store.users().create({
    id: uid,
    name: 'Pengguna Suspend',
    email: 'suspend@karyaloka.test',
    role: 'buyer',
    status: 'suspended',
    suspensionEndsAt: endsAt,
  });
  const req = { user: { id: uid, role: 'buyer', status: 'suspended', suspensionEndsAt: endsAt } };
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
  await requireActive(req, res, () => {
    nextCalled = true;
  });
  assert.equal(nextCalled, false);
  assert.equal(res.statusCode, 403);
  assert.equal(res.body.code, 'ACCOUNT_SUSPENDED');

  const expiredAt = new Date(Date.now() - 1000).toISOString();
  await store.users().update(uid, { suspensionEndsAt: expiredAt });
  req.user.suspensionEndsAt = expiredAt;
  await requireActive(req, res, () => {
    nextCalled = true;
  });
  assert.equal(nextCalled, true);
  assert.equal((await store.users().getById(uid)).status, 'active');
});
