import assert from 'node:assert/strict';
import test from 'node:test';
import { requireRole } from './auth.js';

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
