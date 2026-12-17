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

export const COGS_EXPENSE_CATEGORIES = new Set([
  'bahan baku',
  'hpp',
  'persediaan',
  'stok',
  'kemasan',
  'produksi',
]);

export function classifyExpenseCostType(entry) {
  if (entry?.costType === 'cogs' || entry?.costType === 'operating') {
    return entry.costType;
  }
  if (entry?.expenseClass === 'inventory') return 'cogs';
  if (entry?.expenseClass === 'operational') return 'operating';
  const cat = String(entry?.category || '').trim().toLowerCase();
  return COGS_EXPENSE_CATEGORIES.has(cat) ? 'cogs' : 'operating';
}

export function isOrderSettled(order) {
  if (!order || order.status === 'cancelled') return false;
  if (!order.paymentStatus) return true;
  return String(order.paymentStatus).toUpperCase() === 'PAID';
}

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

export function computeProfitMetrics(entries, productsMap = {}, ordersMap = {}) {
  let rawRevenue = 0;
  let rawCogs = 0;
  let rawOperatingExpense = 0;
  let rawCogsExpense = 0;

  for (const entry of entries || []) {
    if (!entry || entry.voided === true) continue;
    const amount = Number(entry.amount || 0);
    if (!Number.isFinite(amount)) continue;

    if (entry.type === 'income') {
      rawRevenue += amount;
      rawCogs += resolveCashflowCogs(entry, productsMap, ordersMap);
    } else if (entry.type === 'expense') {
      if (classifyExpenseCostType(entry) === 'cogs') {
        rawCogsExpense += amount;
      } else {
        rawOperatingExpense += amount;
      }
    }
  }

  const revenue = Math.round(rawRevenue);
  const cogs = Math.round(rawCogs);
  const grossProfit = revenue - cogs;
  const operatingExpense = Math.round(rawOperatingExpense);
  const cogsExpense = Math.round(rawCogsExpense);
  const expense = operatingExpense + cogsExpense;
  const netProfit = grossProfit - operatingExpense;
  const balance = revenue - expense;

  return {
    revenue,
    cogs,
    grossProfit,
    operatingExpense,
    cogsExpense,
    expense,
    netProfit,
    profit: netProfit,
    balance,
  };
}

export function buildDailySeries(cashflows, productsMap = {}, ordersMap = {}, days = 7) {
  const dayBuckets = [];
  const entriesByDate = new Map();
  const nowMs = Date.now();

  for (let offset = days - 1; offset >= 0; offset--) {
    const dateKey = toWibDateKey(nowMs - offset * 24 * 60 * 60 * 1000);
    dayBuckets.push({
      date: dateKey,
      label: formatShortDateId(dateKey),
    });
    entriesByDate.set(dateKey, []);
  }

  for (const entry of cashflows || []) {
    if (!entry || entry.voided === true) continue;
    const key = toWibDateKey(entry.createdAt);
    const list = key ? entriesByDate.get(key) : null;
    if (list) list.push(entry);
  }

  return dayBuckets.map((bucket) => {
    const metrics = computeProfitMetrics(entriesByDate.get(bucket.date) || [], productsMap, ordersMap);
    return {
      date: bucket.date,
      label: bucket.label,
      ...metrics,
    };
  });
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
    if (!isOrderSettled(order)) continue;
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
    (String(order.paymentStatus || '').toLowerCase() === 'paid' ||
      (!order.paymentStatus && order.status === 'completed'))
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
  const activeOrders = orders.filter((order) => order.status !== 'cancelled' && isPaidOrder(order) && isOrderSettled(order));
  const activeCashflows = cashflows.filter(
    (cashflow) =>
      !cashflow.voided &&
      (cashflow.type !== 'income' || isCashflowForPaidOrder(cashflow, ordersMap))
  );

  const recordedOrderIds = new Set(
    activeCashflows
      .filter((c) => c.type === 'income' && c.orderId)
      .map((c) => c.orderId)
  );

  const syntheticOrderIncomes = [];
  for (const order of activeOrders) {
    if (recordedOrderIds.has(order.id)) continue;
    const orderHpp = (order.items || []).reduce((sum, item) => {
      const unitHpp =
        Number(item.hpp) ||
        Number(productsMap[item.productId]?.hpp ?? productsMap[item.productId]?.hppCost ?? 0);
      return sum + unitHpp * Number(item.quantity || 1);
    }, 0);
    syntheticOrderIncomes.push({
      type: 'income',
      amount: Number(order.total || 0),
      hppTotal: orderHpp,
      orderId: order.id,
      voided: false,
      createdAt: order.createdAt,
    });
  }

  const unifiedCashflows = [...activeCashflows, ...syntheticOrderIncomes];
  const metrics = computeProfitMetrics(unifiedCashflows, productsMap, ordersMap);
  const dailySeries = buildDailySeries(unifiedCashflows, productsMap, ordersMap, 7);
  const sectorBreakdown = buildSectorBreakdown(merchants, products, activeOrders, activeCashflows);
  const sevenDayRevenue = dailySeries.reduce((sum, day) => sum + day.revenue, 0);
  const sevenDayNetProfit = dailySeries.reduce((sum, day) => sum + day.netProfit, 0);

  const productMargins = products
    .filter((p) => {
      const price = Number(p.price);
      const cost = Number(p.hpp ?? p.hppCost ?? 0);
      return Number.isFinite(price) && price > 0 && Number.isFinite(cost) && cost > 0;
    })
    .map((p) => {
      const price = Number(p.price);
      const cost = Number(p.hpp ?? p.hppCost ?? 0);
      const pct = ((price - cost) / price) * 100;
      return Math.min(100, Math.max(0, pct));
    });

  const avgMarginPct = productMargins.length
    ? Math.round(productMargins.reduce((sum, m) => sum + m, 0) / productMargins.length)
    : 0;

  return {
    totalRevenue: metrics.revenue,
    totalCogs: metrics.cogs,
    totalGrossProfit: metrics.grossProfit,
    totalOperatingExpense: metrics.operatingExpense,
    totalCogsExpense: metrics.cogsExpense,
    totalExpense: metrics.expense,
    totalNetProfit: metrics.netProfit,
    totalProfit: metrics.netProfit,
    sevenDayRevenue,
    sevenDayNetProfit,
    profitFormula: 'revenue - cogs - operatingExpense',
    activeUmkms: merchants.length,
    totalOrders: activeOrders.length,
    avgMarginPct,
    marginProductCount: productMargins.length,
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
    const costType = classifyExpenseCostType(data);
    entry.costType = costType;
    entry.expenseClass = costType === 'cogs' ? 'inventory' : 'operational';
  } else {
    delete entry.expenseClass;
    delete entry.costType;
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

  const byCategory = {};
  for (const c of activeItems) {
    const key = `${c.type}:${c.category}`;
    byCategory[key] = (byCategory[key] || 0) + Number(c.amount || 0);
  }

  const productsMap = Object.fromEntries(products.map((p) => [p.id, p]));

  const paymentBreakdown = {
    cash: { count: 0, amount: 0 },
    qris: { count: 0, amount: 0 },
    transfer: { count: 0, amount: 0 },
    debt: { count: 0, amount: 0 },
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

  const metrics = computeProfitMetrics(activeItems, productsMap, ordersMap);
  const dailySeries = buildDailySeries(activeItems, productsMap, ordersMap, 7);
  const activeOrders = orders
    .filter((order) => order.status !== 'cancelled' && isPaidOrder(order) && isOrderSettled(order))
    .map((o) => ({
      ...o,
      items: (o.items || []).filter((item) => item.merchantId === merchantId || !item.merchantId),
    }));

  // Piutang belum dibayar (hanya transaksi hutang UNPAID yang tidak dibatalkan)
  const unpaidDebtOrders = orders.filter(
    (o) => o.paymentMethod === 'debt' && o.paymentStatus === 'UNPAID' && o.status !== 'cancelled'
  );
  const outstandingReceivables = Math.round(
    unpaidDebtOrders.reduce((sum, o) => sum + Number(o.total || 0), 0)
  );
  const debtCustomerKeys = new Set(
    unpaidDebtOrders.map((o) =>
      String(o.customerPhone || o.customerName || o.id).trim().toLowerCase()
    )
  );

  // Ringkasan produk & produk terlaris
  let activeProducts = 0;
  let lowStockProducts = 0;
  let emptyStockProducts = 0;
  for (const p of products) {
    const stock = Math.max(0, Number(p.stock || 0));
    const minAlert = Number(p.minStockAlert ?? 5);
    if (stock <= 0) emptyStockProducts += 1;
    else {
      activeProducts += 1;
      if (stock <= minAlert) lowStockProducts += 1;
    }
  }

  const soldByProduct = new Map();
  for (const order of orders) {
    if (order.status === 'cancelled') continue;
    if (order.paymentMethod === 'qris' && order.paymentStatus !== 'PAID') continue;
    for (const item of order.items || []) {
      if (item.merchantId && item.merchantId !== merchantId) continue;
      const cur = soldByProduct.get(item.productId) || {
        productId: item.productId,
        name: item.name,
        quantity: 0,
        revenue: 0,
      };
      cur.quantity += Number(item.quantity || 0);
      cur.revenue += Number(item.subtotal || 0);
      soldByProduct.set(item.productId, cur);
    }
  }
  const topProducts = Array.from(soldByProduct.values())
    .sort((a, b) => b.quantity - a.quantity || b.revenue - a.revenue)
    .slice(0, 5);
  const sectorBreakdown = buildSectorBreakdown(
    merchant ? [merchant] : [],
    products,
    activeOrders,
    activeItems
  );

  return {
    income: metrics.revenue,
    cogs: metrics.cogs,
    grossProfit: metrics.grossProfit,
    operatingExpense: metrics.operatingExpense,
    cogsExpense: metrics.cogsExpense,
    expense: metrics.expense,
    netProfit: metrics.netProfit,
    balance: metrics.balance,
    outstandingReceivables,
    unpaidDebtCount: unpaidDebtOrders.length,
    debtCustomerCount: debtCustomerKeys.size,
    totalSalesValue: metrics.revenue + outstandingReceivables,
    paidOrdersCount: activeOrders.length,
    productSummary: {
      total: products.length,
      active: activeProducts,
      lowStock: lowStockProducts,
      emptyStock: emptyStockProducts,
      topProducts,
    },
    profitFormula: 'revenue - cogs - operatingExpense',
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
