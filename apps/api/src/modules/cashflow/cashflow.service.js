import { store } from '../../lib/store.js';
import { AppError } from '../../middleware/error.js';

export async function getImpactSummary() {
  const [merchants, products, orders, cashflows] = await Promise.all([
    store.merchants().getAll(),
    store.products().getAll(),
    store.orders().getAll(),
    store.cashflows().getAll(),
  ]);

  const incomeFromCashflow = cashflows
    .filter((c) => c.type === 'income')
    .reduce((sum, c) => sum + Number(c.amount || 0), 0);

  const revenueFromOrders = orders
    .filter(
      (order) =>
        order.paymentStatus === 'paid' ||
        (!order.paymentStatus && order.status === 'completed')
    )
    .reduce((sum, order) => sum + Number(order.total || 0), 0);
  const totalRevenue = Math.max(incomeFromCashflow, revenueFromOrders);

  const productMargins = products
    .filter((p) => Number(p.price) > 0)
    .map((p) => {
      const cost = Number(p.hpp ?? p.hppCost ?? 0);
      return ((Number(p.price) - cost) / Number(p.price)) * 100;
    });

  const avgMarginPct = productMargins.length
    ? Math.round(productMargins.reduce((sum, m) => sum + m, 0) / productMargins.length)
    : 0;

  return {
    totalRevenue,
    activeUmkms: merchants.length,
    totalOrders: orders.length,
    avgMarginPct,
    totalProducts: products.length,
  };
}

export async function listCashflows(merchantId, query = {}) {
  let items = await store.cashflows().find((c) => c.merchantId === merchantId);

  if (query.type) {
    items = items.filter((c) => c.type === query.type);
  }
  if (query.from) {
    items = items.filter((c) => c.createdAt >= query.from);
  }
  if (query.to) {
    items = items.filter((c) => c.createdAt <= query.to);
  }

  items.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  return items;
}

export async function createCashflow(merchantId, data) {
  return store.cashflows().create({
    ...data,
    merchantId,
    createdAt: data.date || new Date().toISOString(),
  });
}

export async function getSummary(merchantId) {
  const items = await store.cashflows().find((c) => c.merchantId === merchantId);

  const income = items.filter((c) => c.type === 'income').reduce((s, c) => s + c.amount, 0);
  const expense = items.filter((c) => c.type === 'expense').reduce((s, c) => s + c.amount, 0);

  const byCategory = {};
  for (const c of items) {
    const key = `${c.type}:${c.category}`;
    byCategory[key] = (byCategory[key] || 0) + c.amount;
  }

  return {
    income,
    expense,
    balance: income - expense,
    byCategory,
    totalTransactions: items.length,
  };
}

export async function deleteCashflow(id, merchantId) {
  const item = await store.cashflows().getById(id);
  if (!item) throw new AppError('Data cashflow tidak ditemukan', 404);
  if (item.merchantId !== merchantId) throw new AppError('Akses ditolak', 403);
  await store.cashflows().remove(id);
  return { success: true };
}
