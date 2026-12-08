import { store } from '../../lib/store.js';
import { AppError } from '../../middleware/error.js';

const WIB_OFFSET_MS = 7 * 60 * 60 * 1000;
const MONTH_NAMES_ID = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];

const SECTOR_ALIASES = {
  kuliner: 'Kuliner',
  makanan: 'Kuliner',
  minuman: 'Kuliner',
  kriya: 'Kriya',
  kerajinan: 'Kriya',
  fesyen: 'Fesyen',
  fashion: 'Fesyen',
  agro: 'Agro',
  kecantikan: 'Kecantikan',
  umum: 'Umum',
};

export function toWibDateKey(dateInput = Date.now()) {
  const ts = typeof dateInput === 'number' ? dateInput : new Date(dateInput).getTime();
  if (!Number.isFinite(ts)) return null;
  const wib = new Date(ts + WIB_OFFSET_MS);
  const year = wib.getUTCFullYear();
  const month = String(wib.getUTCMonth() + 1).padStart(2, '0');
  const day = String(wib.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function formatShortDateId(dateKey) {
  const [, monthStr, dayStr] = String(dateKey || '').split('-');
  const monthIdx = Number(monthStr) - 1;
  if (!dayStr || !MONTH_NAMES_ID[monthIdx]) return dateKey;
  return `${dayStr} ${MONTH_NAMES_ID[monthIdx]}`;
}

export function normalizeSector(category) {
  const key = String(category || '').trim().toLowerCase();
  return SECTOR_ALIASES[key] || 'Umum';
}

function resolveCashflowCogs(entry, productsMap, ordersMap) {
  const explicitHpp = Number(entry.hppTotal);
  if (entry.hppTotal !== undefined && entry.hppTotal !== null && Number.isFinite(explicitHpp)) {
    return explicitHpp;
  }

  const order = entry.orderId ? ordersMap[entry.orderId] : null;
  if (order && Array.isArray(order.items)) {
    const matchedItem = entry.productId
      ? order.items.find((i) => i.productId === entry.productId)
      : order.items[0];
    if (matchedItem) {
      const unitHpp =
        Number(matchedItem.hpp) ||
        Number(productsMap[matchedItem.productId]?.hpp ?? productsMap[matchedItem.productId]?.hppCost ?? 0);
      return unitHpp * Number(matchedItem.quantity || 1);
    }
  }

  if (entry.productId && productsMap[entry.productId]) {
    const prod = productsMap[entry.productId];
    const unitPrice = Number(prod.price || 0);
    const unitHpp = Number(prod.hpp ?? prod.hppCost ?? 0);
    if (unitPrice > 0 && unitHpp > 0) {
      const approxQty = Math.max(1, Math.round(Number(entry.amount || 0) / unitPrice));
      return unitHpp * approxQty;
    }
  }

  return 0;
}

export function buildDailySeries(cashflows, productsMap = {}, ordersMap = {}, days = 7) {
  const buckets = [];
  const bucketMap = new Map();
  const nowMs = Date.now();

  for (let offset = days - 1; offset >= 0; offset--) {
    const dateKey = toWibDateKey(nowMs - offset * 24 * 60 * 60 * 1000);
    const bucket = {
      date: dateKey,
      label: formatShortDateId(dateKey),
      revenue: 0,
      expense: 0,
      operatingExpense: 0,
      cogs: 0,
      grossProfit: 0,
      profit: 0,
    };
    buckets.push(bucket);
    bucketMap.set(dateKey, bucket);
  }

  for (const entry of cashflows) {
    if (entry.voided === true) continue;
    const key = toWibDateKey(entry.createdAt);
    const bucket = key ? bucketMap.get(key) : null;
    if (!bucket) continue;

    const amount = Number(entry.amount || 0);
    if (!Number.isFinite(amount)) continue;

    if (entry.type === 'income') {
      bucket.revenue += amount;
      bucket.cogs += resolveCashflowCogs(entry, productsMap, ordersMap);
    } else if (entry.type === 'expense') {
      bucket.expense += amount;
      if (entry.expenseClass !== 'inventory') {
        bucket.operatingExpense += amount;
      }
    }
  }

  for (const bucket of buckets) {
    const revenue = Math.round(bucket.revenue);
    const expense = Math.round(bucket.expense);
    const operatingExpense = Math.round(bucket.operatingExpense);
    const cogs = Math.round(bucket.cogs);
    const grossProfit = revenue - cogs;
    bucket.revenue = revenue;
    bucket.expense = expense;
    bucket.operatingExpense = operatingExpense;
    bucket.cogs = cogs;
    bucket.grossProfit = grossProfit;
    bucket.profit = grossProfit - operatingExpense;
  }

  return buckets;
}

export function buildSectorBreakdown(merchants, products, orders, cashflows) {
  const sectorMap = new Map();
  const merchantSectorSets = new Map();
  const productsMap = Object.fromEntries(products.map((p) => [p.id, p]));
  const merchantsMap = Object.fromEntries(merchants.map((m) => [m.id, m]));

  function ensureSector(sectorName) {
    if (!sectorMap.has(sectorName)) {
      sectorMap.set(sectorName, {
        sector: sectorName,
        umkmCount: 0,
        productCount: 0,
        revenue: 0,
        sharePct: 0,
      });
      merchantSectorSets.set(sectorName, new Set());
    }
    return sectorMap.get(sectorName);
  }

  for (const m of merchants) {
    const sector = normalizeSector(m.category);
    ensureSector(sector);
    merchantSectorSets.get(sector).add(m.id);
  }

  for (const p of products) {
    const sector = normalizeSector(p.category || merchantsMap[p.merchantId]?.category);
    const entry = ensureSector(sector);
    entry.productCount += 1;
    if (p.merchantId) {
      merchantSectorSets.get(sector).add(p.merchantId);
    }
  }

  const orderIdsCounted = new Set();
  for (const order of orders) {
    if (order.status === 'cancelled') continue;
    orderIdsCounted.add(order.id);
    for (const item of order.items || []) {
      const prod = productsMap[item.productId];
      const merchant = merchantsMap[item.merchantId || order.merchantId];
      const sector = normalizeSector(prod?.category || merchant?.category);
      const entry = ensureSector(sector);
      entry.revenue += Math.round(Number(item.subtotal || 0));
    }
  }

  for (const cf of cashflows) {
    if (cf.voided === true || cf.type !== 'income') continue;
    if (cf.orderId && orderIdsCounted.has(cf.orderId)) continue;
    const prod = cf.productId ? productsMap[cf.productId] : null;
    const merchant = merchantsMap[cf.merchantId];
    const sector = normalizeSector(prod?.category || merchant?.category);
    const entry = ensureSector(sector);
    entry.revenue += Math.round(Number(cf.amount || 0));
  }

  const rows = [];
  for (const [sector, entry] of sectorMap.entries()) {
    entry.umkmCount = merchantSectorSets.get(sector).size;
    if (entry.umkmCount > 0 || entry.productCount > 0 || entry.revenue > 0) {
      rows.push(entry);
    }
  }

  const totalRevenue = rows.reduce((sum, r) => sum + r.revenue, 0);
  const totalProducts = rows.reduce((sum, r) => sum + r.productCount, 0);

  for (const r of rows) {
    if (totalRevenue > 0) {
      r.sharePct = Math.round((r.revenue / totalRevenue) * 100);
    } else if (totalProducts > 0) {
      r.sharePct = Math.round((r.productCount / totalProducts) * 100);
    } else {
      r.sharePct = 0;
    }
  }

  rows.sort((a, b) => b.revenue - a.revenue || b.productCount - a.productCount);
  return rows;
}

function isPaidOrder(order) {
  return (
    order.status !== 'cancelled' &&
    (order.paymentStatus === 'paid' || (!order.paymentStatus && order.status === 'completed'))
  );
}

function isCashflowForPaidOrder(cashflow, ordersMap) {
  if (!cashflow.orderId) return true;
  const order = ordersMap[cashflow.orderId];
  return !order || isPaidOrder(order);
}

export async function getImpactSummary() {
  const [merchants, products, orders, cashflows] = await Promise.all([
    store.merchants().getAll(),
    store.products().getAll(),
    store.orders().getAll(),
    store.cashflows().getAll(),
  ]);

  const productsMap = Object.fromEntries(products.map((p) => [p.id, p]));
  const ordersMap = Object.fromEntries(orders.map((o) => [o.id, o]));
  const activeOrders = orders.filter((order) => order.status !== 'cancelled' && isPaidOrder(order));
  const activeCashflows = cashflows.filter(
    (cashflow) =>
      !cashflow.voided &&
      (cashflow.type !== 'income' || isCashflowForPaidOrder(cashflow, ordersMap))
  );

  const incomeFromCashflow = activeCashflows
    .filter((c) => c.type === 'income')
    .reduce((sum, c) => sum + Number(c.amount || 0), 0);

  const totalExpense = activeCashflows
    .filter((c) => c.type === 'expense')
    .reduce((sum, c) => sum + Number(c.amount || 0), 0);

  const revenueFromOrders = activeOrders.reduce((sum, o) => sum + Number(o.total || 0), 0);
  const totalRevenue = Math.round(Math.max(incomeFromCashflow, revenueFromOrders));

  const dailySeries = buildDailySeries(activeCashflows, productsMap, ordersMap, 7);
  const sectorBreakdown = buildSectorBreakdown(merchants, products, activeOrders, activeCashflows);
  const totalProfit = dailySeries.reduce((sum, day) => sum + day.profit, 0);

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
    totalExpense: Math.round(totalExpense),
    totalProfit: Math.round(totalProfit),
    activeUmkms: merchants.length,
    totalOrders: activeOrders.length,
    avgMarginPct,
    totalProducts: products.length,
    dailySeries,
    sectorBreakdown,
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
  const entry = {
    ...data,
    voided: false,
    merchantId,
    createdAt: data.date || new Date().toISOString(),
  };
  if (data.type === 'expense') {
    entry.expenseClass = data.expenseClass || 'operational';
  } else {
    delete entry.expenseClass;
  }
  return store.cashflows().create(entry);
}

export async function getSummary(merchantId) {
  const [items, products, orders, merchant] = await Promise.all([
    store.cashflows().find((c) => c.merchantId === merchantId),
    store.products().find((p) => p.merchantId === merchantId),
    store.orders().find((o) => o.merchantId === merchantId || o.merchantIds?.includes(merchantId)),
    store.merchants().getById(merchantId),
  ]);

  const ordersMap = Object.fromEntries(orders.map((o) => [o.id, o]));
  const visibleItems = items.filter(
    (c) => c.type !== 'income' || isCashflowForPaidOrder(c, ordersMap)
  );
  const activeItems = visibleItems.filter((c) => !c.voided);
  const voidedCount = visibleItems.length - activeItems.length;

  const income = Math.round(
    activeItems.filter((c) => c.type === 'income').reduce((s, c) => s + Number(c.amount || 0), 0)
  );
  const expense = Math.round(
    activeItems.filter((c) => c.type === 'expense').reduce((s, c) => s + Number(c.amount || 0), 0)
  );

  const byCategory = {};
  for (const c of activeItems) {
    const key = `${c.type}:${c.category}`;
    byCategory[key] = (byCategory[key] || 0) + Number(c.amount || 0);
  }

  const productsMap = Object.fromEntries(products.map((p) => [p.id, p]));
  const cogs = Math.round(
    activeItems
      .filter((c) => c.type === 'income')
      .reduce((sum, c) => sum + resolveCashflowCogs(c, productsMap, ordersMap), 0)
  );
  const operatingExpense = Math.round(
    activeItems
      .filter((c) => c.type === 'expense' && c.expenseClass !== 'inventory')
      .reduce((sum, c) => sum + Number(c.amount || 0), 0)
  );
  const grossProfit = income - cogs;
  const netProfit = grossProfit - operatingExpense;

  const paymentBreakdown = {
    cash: { count: 0, amount: 0 },
    qris: { count: 0, amount: 0 },
    transfer: { count: 0, amount: 0 },
  };

  for (const c of activeItems) {
    if (c.type !== 'income') continue;
    const method =
      c.paymentMethod ||
      (c.orderId ? ordersMap[c.orderId]?.paymentMethod : null) ||
      'cash';
    const target = paymentBreakdown[method] ? method : 'cash';
    paymentBreakdown[target].count += 1;
    paymentBreakdown[target].amount += Math.round(Number(c.amount || 0));
  }

  const dailySeries = buildDailySeries(activeItems, productsMap, ordersMap, 7);
  const activeOrders = orders
    .filter((order) => order.status !== 'cancelled' && isPaidOrder(order))
    .map((o) => ({
      ...o,
      items: (o.items || []).filter((item) => item.merchantId === merchantId || !item.merchantId),
    }));
  const sectorBreakdown = buildSectorBreakdown(
    merchant ? [merchant] : [],
    products,
    activeOrders,
    activeItems
  );

  return {
    income,
    expense,
    balance: income - expense,
    cogs,
    grossProfit,
    operatingExpense,
    netProfit,
    byCategory,
    totalTransactions: activeItems.length,
    voidedCount,
    dailySeries,
    paymentBreakdown,
    sectorBreakdown,
  };
}

export async function deleteCashflow(id, merchantId) {
  const item = await store.cashflows().getById(id);
  if (!item) throw new AppError('Data cashflow tidak ditemukan', 404);
  if (item.merchantId !== merchantId) throw new AppError('Akses ditolak', 403);
  await store.cashflows().remove(id);
  return { success: true };
}
