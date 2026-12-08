import assert from 'node:assert/strict';
import test from 'node:test';
import { initStore, store } from '../../lib/store.js';
import { reactivateUser, suspendUser, warnUser } from './admin.service.js';

await initStore();

test('admin moderation records warnings, suspends for seven days, and can reactivate early', async () => {
  const userId = 'admin-service-buyer-test';
  await store.users().create({
    id: userId,
    name: 'Pembeli Uji',
    email: 'admin-service-buyer@karyaloka.test',
    role: 'buyer',
    status: 'active',
  });

  const warning = await warnUser('admin-test', userId, 'Pelanggaran aturan toko');
  assert.equal(warning.moderationHistory[0].type, 'warning');

  const suspended = await suspendUser('admin-test', userId, 'Pelanggaran berulang');
  const duration = Date.parse(suspended.suspensionEndsAt) - Date.parse(suspended.moderationHistory[1].createdAt);
  assert.equal(suspended.status, 'suspended');
  assert.ok(Math.abs(duration - 7 * 24 * 60 * 60 * 1000) < 1000);

  const reactivated = await reactivateUser('admin-test', userId, 'Banding diterima');
  assert.equal(reactivated.status, 'active');
  assert.equal(reactivated.suspensionEndsAt, null);
  assert.equal(reactivated.moderationHistory.at(-1).type, 'reactivation');
});
