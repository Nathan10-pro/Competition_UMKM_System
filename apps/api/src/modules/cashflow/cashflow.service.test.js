import assert from 'node:assert/strict';
import { nanoid } from 'nanoid';
import test from 'node:test';
import { initStore, store } from '../../lib/store.js';
import { getImpactSummary, getSummary } from './cashflow.service.js';

await initStore();

test('impact revenue excludes online orders until payment is paid', async () => {
  const before = await getImpactSummary();
  const orderId = `unpaid-${nanoid(8)}`;
  await store.orders().create({
    id: orderId,
    buyerId: 'buyer-pos-test',
    merchantId: 'merchant-pos-test',
    items: [],
    total: 1_000_000_000,
    status: 'pending',
    source: 'online',
    paymentStatus: 'pending',
  });
  await store.cashflows().create({
    orderId,
    merchantId: 'merchant-pos-test',
    type: 'income',
    category: 'penjualan',
    amount: 1_000_000_000,
  });

  const after = await getImpactSummary();
  assert.equal(after.totalRevenue, before.totalRevenue);
});

test('getImpactSummary returns 7-day dailySeries and sectorBreakdown', async () => {
  const impact = await getImpactSummary();

  assert.equal(Array.isArray(impact.dailySeries), true);
  assert.equal(impact.dailySeries.length, 7);
  for (const day of impact.dailySeries) {
    assert.equal(typeof day.date, 'string');
    assert.equal(typeof day.label, 'string');
    assert.equal(Number.isFinite(day.revenue), true);
    assert.equal(Number.isFinite(day.profit), true);
  }

  assert.equal(Array.isArray(impact.sectorBreakdown), true);
  assert.ok(impact.sectorBreakdown.length > 0);
  const sectors = impact.sectorBreakdown.map((s) => s.sector);
  assert.equal(sectors.includes('Kuliner'), true);
});

test('getSummary excludes voided cashflows and breaks down payment methods', async () => {
  const merchantId = 'cf_test_mrc_1';
  await store.merchants().create({
    id: merchantId,
    userId: merchantId,
    businessName: 'Usaha Uji Cashflow',
    city: 'Semarang',
    category: 'Kuliner',
    verified: true,
  });

  await store.cashflows().create({
    merchantId,
    type: 'income',
    category: 'penjualan',
    amount: 100000,
    hppTotal: 45000,
    paymentMethod: 'qris',
    voided: false,
    description: 'Penjualan QRIS valid',
  });
  await store.cashflows().create({
    merchantId,
    type: 'income',
    category: 'penjualan',
    amount: 80000,
    hppTotal: 30000,
    paymentMethod: 'cash',
    voided: true,
    description: 'Penjualan dibatalkan',
  });
  await store.cashflows().create({
    merchantId,
    type: 'expense',
    category: 'bahan baku',
    amount: 25000,
    voided: false,
    description: 'Beli bahan',
  });

  const summary = await getSummary(merchantId);
  assert.equal(summary.income, 100000);
  assert.equal(summary.expense, 25000);
  assert.equal(summary.balance, 75000);
  assert.equal(summary.totalTransactions, 2);
  assert.equal(summary.voidedCount, 1);
  assert.equal(summary.paymentBreakdown.qris.count, 1);
  assert.equal(summary.paymentBreakdown.qris.amount, 100000);
  assert.equal(summary.paymentBreakdown.cash.count, 0);
  assert.equal(summary.dailySeries.length, 7);
});
