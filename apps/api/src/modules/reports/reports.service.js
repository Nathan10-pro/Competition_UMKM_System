import { store } from '../../lib/store.js';

const WIB_OFFSET_MS = 7 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

function toWibDateKey(dateInput) {
  const timestamp = new Date(dateInput).getTime();
  if (!Number.isFinite(timestamp)) return null;
  return new Date(timestamp + WIB_OFFSET_MS).toISOString().slice(0, 10);
}

function getLastSevenWibDays(now = Date.now()) {
  const todayWib = new Date(now + WIB_OFFSET_MS);
  todayWib.setUTCHours(0, 0, 0, 0);
  const start = todayWib.getTime() - WIB_OFFSET_MS - 6 * DAY_MS;
  return Array.from({ length: 7 }, (_, index) => {
    const tanggal = toWibDateKey(start + index * DAY_MS);
    return {
      tanggal,
      omzet: 0,
      laba: 0,
      labaKotor: 0,
      labaBersih: 0,
      pengeluaranOperasional: 0,
    };
  });
}

function isPaidOrder(order) {
  return order.status !== 'cancelled' &&
    (order.paymentStatus === 'paid' || (!order.paymentStatus && order.status === 'completed'));
}

export async function getMerchantImpactReport(merchantId) {
  const chart7Hari = getLastSevenWibDays();
  const daysByDate = new Map(chart7Hari.map((day) => [day.tanggal, day]));
  const [orders, cashflows] = await Promise.all([
    store.orders().getAll(),
    store.cashflows().find((cashflow) => cashflow.merchantId === merchantId),
  ]);
  const sektorMap = new Map();
  let transaksi = 0;

  for (const order of orders) {
    if (!isPaidOrder(order)) continue;
    const dateKey = toWibDateKey(order.createdAt);
    const day = dateKey ? daysByDate.get(dateKey) : null;
    if (!day) continue;

    const orderBelongsToMerchant =
      order.merchantId === merchantId || order.merchantIds?.includes(merchantId);
    if (!orderBelongsToMerchant) continue;

    const items = (order.items || []).filter(
      (item) => (item.merchantId || order.merchantId) === merchantId
    );
    if (!items.length) continue;
    transaksi += 1;

    for (const item of items) {
      const quantity = Number(item.quantity) || 0;
      const price = Number(item.price) || 0;
      const hpp = Number(item.hpp) || 0;
      const omzet = price * quantity;
      const laba = omzet - hpp * quantity;
      const sektor = String(item.category || '').trim() || 'Lainnya';

      day.omzet += omzet;
      day.labaKotor += laba;
      sektorMap.set(sektor, (sektorMap.get(sektor) || 0) + omzet);
    }
  }

  for (const cashflow of cashflows) {
    if (
      cashflow.voided === true ||
      cashflow.type !== 'expense' ||
      cashflow.expenseClass === 'inventory'
    ) {
      continue;
    }

    const dateKey = toWibDateKey(cashflow.createdAt);
    const day = dateKey ? daysByDate.get(dateKey) : null;
    const amount = Number(cashflow.amount);
    if (!day || !Number.isFinite(amount)) continue;
    day.pengeluaranOperasional += amount;
  }

  for (const day of chart7Hari) {
    day.labaKotor = Math.round(day.labaKotor);
    day.pengeluaranOperasional = Math.round(day.pengeluaranOperasional);
    day.laba = day.labaKotor;
    day.labaBersih = day.labaKotor - day.pengeluaranOperasional;
  }

  const omzet = chart7Hari.reduce((sum, day) => sum + day.omzet, 0);
  const labaKotor = chart7Hari.reduce((sum, day) => sum + day.labaKotor, 0);
  const pengeluaranOperasional = chart7Hari.reduce(
    (sum, day) => sum + day.pengeluaranOperasional,
    0
  );
  const labaBersih = chart7Hari.reduce((sum, day) => sum + day.labaBersih, 0);
  const sebaranSektor = Array.from(sektorMap, ([sektor, sectorOmzet]) => ({
    sektor,
    omzet: sectorOmzet,
    persen: omzet ? Math.round((sectorOmzet / omzet) * 100) : 0,
  })).sort((a, b) => b.omzet - a.omzet);

  return {
    summary: {
      omzet,
      laba: labaKotor,
      labaKotor,
      pengeluaranOperasional,
      labaBersih,
      transaksi,
      periode: '7hari',
    },
    chart7Hari,
    sebaranSektor,
  };
}
