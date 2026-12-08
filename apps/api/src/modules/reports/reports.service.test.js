import assert from 'node:assert/strict';
import { nanoid } from 'nanoid';
import test from 'node:test';
import { initStore, store } from '../../lib/store.js';
import { getMerchantImpactReport } from './reports.service.js';

await initStore();

test('merchant impact report aggregates only paid merchant orders for seven WIB days', async () => {
  const merchantId = `impact-${nanoid(8)}`;
  const now = Date.now();
  const recentDate = (daysAgo) => new Date(now - daysAgo * 24 * 60 * 60 * 1000).toISOString();
  const createOrder = (id, overrides = {}) =>
    store.orders().create({
      id,
      merchantId,
      merchantIds: [merchantId],
      status: 'completed',
      paymentStatus: 'paid',
      createdAt: recentDate(0),
      items: [],
      ...overrides,
    });

  await createOrder(`impact-today-${nanoid(6)}`, {
    items: [
      { merchantId, price: 10_000, hpp: 4_000, quantity: 2, category: 'Kuliner' },
    ],
  });
  await createOrder(`impact-week-${nanoid(6)}`, {
    createdAt: recentDate(6),
    items: [{ merchantId, price: 5_000, hpp: 2_000, quantity: 1, category: 'Kriya' }],
  });
  await createOrder(`impact-old-${nanoid(6)}`, {
    createdAt: recentDate(7),
    items: [{ merchantId, price: 1_000_000, hpp: 0, quantity: 1, category: 'Lain' }],
  });
  const unpaidOrderId = `impact-unpaid-${nanoid(6)}`;
  await createOrder(unpaidOrderId, {
    paymentStatus: 'pending',
    status: 'pending',
    items: [{ merchantId, price: 1_000_000, hpp: 0, quantity: 1, category: 'Lain' }],
  });
  await createOrder(`impact-other-${nanoid(6)}`, {
    merchantId: `other-${nanoid(6)}`,
    merchantIds: [],
    items: [{ merchantId: 'other', price: 1_000_000, hpp: 0, quantity: 1, category: 'Lain' }],
  });
  await store.cashflows().create({
    id: `impact-operational-expense-${nanoid(6)}`,
    merchantId,
    type: 'expense',
    category: 'operasional',
    amount: 3_000,
    createdAt: recentDate(0),
    voided: false,
  });
  await store.cashflows().create({
    id: `impact-unpaid-order-expense-${nanoid(6)}`,
    orderId: unpaidOrderId,
    merchantId,
    type: 'expense',
    category: 'operasional',
    amount: 2_000,
    createdAt: recentDate(0),
    voided: false,
  });
  await store.cashflows().create({
    id: `impact-inventory-expense-${nanoid(6)}`,
    merchantId,
    type: 'expense',
    category: 'persediaan',
    amount: 5_000,
    expenseClass: 'inventory',
    createdAt: recentDate(0),
    voided: false,
  });

  const report = await getMerchantImpactReport(merchantId);

  assert.deepEqual(report.summary, {
    omzet: 25_000,
    laba: 15_000,
    labaKotor: 15_000,
    pengeluaranOperasional: 5_000,
    labaBersih: 10_000,
    transaksi: 2,
    periode: '7hari',
  });
  assert.equal(report.chart7Hari.length, 7);
  assert.equal(report.chart7Hari.reduce((sum, day) => sum + day.omzet, 0), 25_000);
  assert.equal(report.chart7Hari.reduce((sum, day) => sum + day.labaBersih, 0), 10_000);
  assert.deepEqual(report.sebaranSektor, [
    { sektor: 'Kuliner', omzet: 20_000, persen: 80 },
    { sektor: 'Kriya', omzet: 5_000, persen: 20 },
  ]);
});

test('merchant impact report keeps missing item categories as Lainnya', async () => {
  const merchantId = `impact-category-${nanoid(8)}`;
  await store.orders().create({
    id: `impact-category-order-${nanoid(6)}`,
    merchantId,
    status: 'completed',
    paymentStatus: 'paid',
    createdAt: new Date().toISOString(),
    items: [{ merchantId, price: 100, hpp: 40, quantity: 1 }],
  });
  await store.cashflows().create({
    id: `impact-legacy-expense-${nanoid(6)}`,
    merchantId,
    type: 'expense',
    category: 'operasional',
    amount: 30,
    createdAt: new Date().toISOString(),
    voided: false,
  });

  const report = await getMerchantImpactReport(merchantId);
  assert.deepEqual(report.sebaranSektor, [{ sektor: 'Lainnya', omzet: 100, persen: 100 }]);
  assert.equal(report.summary.labaKotor, 60);
  assert.equal(report.summary.labaBersih, 30);
});
