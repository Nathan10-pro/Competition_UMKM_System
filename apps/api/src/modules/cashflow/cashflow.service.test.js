import assert from 'node:assert/strict';
import { nanoid } from 'nanoid';
import test from 'node:test';
import { initStore, store } from '../../lib/store.js';
import { getImpactSummary } from './cashflow.service.js';

await initStore();

test('impact revenue excludes online orders until payment is paid', async () => {
  const before = await getImpactSummary();
  await store.orders().create({
    id: `unpaid-${nanoid(8)}`,
    buyerId: 'buyer-pos-test',
    merchantId: 'merchant-pos-test',
    items: [],
    total: 1_000_000_000,
    status: 'pending',
    source: 'online',
    paymentStatus: 'pending',
  });

  const after = await getImpactSummary();
  assert.equal(after.totalRevenue, before.totalRevenue);
});
