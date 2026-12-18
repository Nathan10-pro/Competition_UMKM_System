import assert from 'node:assert/strict';
import { nanoid } from 'nanoid';
import test from 'node:test';
import { initStore, store } from '../../lib/store.js';
import { createCashflow, getImpactSummary, getSummary } from './cashflow.service.js';
import { createCashflowSchema } from './cashflow.schema.js';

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
  await store.cashflows().create({
    orderId,
    merchantId: 'merchant-pos-test',
    type: 'expense',
    category: 'operasional',
    amount: 1_234,
    createdAt: new Date().toISOString(),
    voided: false,
  });

  const after = await getImpactSummary();
  assert.equal(after.totalRevenue, before.totalRevenue);
  assert.equal(after.totalExpense, before.totalExpense + 1_234);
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
    costType: 'operating',
    amount: 25000,
    voided: false,
    description: 'Beli bahan',
  });
  await store.cashflows().create({
    merchantId,
    type: 'expense',
    category: 'stok barang',
    amount: 10000,
    expenseClass: 'inventory',
    voided: false,
    description: 'Pembelian persediaan',
  });

  const summary = await getSummary(merchantId);
  assert.equal(summary.income, 100000);
  assert.equal(summary.expense, 35000);
  assert.equal(summary.balance, 65000);
  assert.equal(summary.cogs, 45000);
  assert.equal(summary.grossProfit, 55000);
  assert.equal(summary.cogsExpense, 10000);
  assert.equal(summary.operatingExpense, 25000);
  assert.equal(summary.netProfit, 30000);
  assert.equal(summary.totalTransactions, 3);
  assert.equal(summary.voidedCount, 1);
  assert.equal(summary.paymentBreakdown.qris.count, 1);
  assert.equal(summary.paymentBreakdown.qris.amount, 100000);
  assert.equal(summary.paymentBreakdown.cash.count, 0);
  assert.equal(summary.dailySeries.length, 7);
  assert.equal(summary.dailySeries.reduce((sum, day) => sum + day.profit, 0), 30000);
});

test('new expenses default to operational and accept inventory classification', async () => {
  const merchantId = `cf-class-${nanoid(8)}`;
  const payload = {
    type: 'expense',
    category: 'operasional',
    amount: 1000,
  };
  assert.equal(createCashflowSchema.parse(payload).expenseClass, undefined);
  assert.equal(
    createCashflowSchema.parse({ ...payload, expenseClass: 'inventory' }).expenseClass,
    'inventory'
  );
  assert.throws(() =>
    createCashflowSchema.parse({ ...payload, expenseClass: 'unknown' })
  );
  assert.throws(() =>
    createCashflowSchema.parse({
      type: 'income',
      category: 'penjualan',
      amount: 1000,
      expenseClass: 'inventory',
    })
  );

  const legacyCompatible = await createCashflow(merchantId, payload);
  assert.equal(legacyCompatible.expenseClass, 'operational');
});
