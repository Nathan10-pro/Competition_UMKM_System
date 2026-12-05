import { store } from '../../lib/store.js';
import { AppError } from '../../middleware/error.js';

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

  // Group by category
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
  // Jangan hapus yang berasal dari order otomatis? Untuk MVP boleh
  await store.cashflows().remove(id);
  return { success: true };
}
