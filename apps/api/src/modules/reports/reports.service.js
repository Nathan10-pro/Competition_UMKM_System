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
    return { tanggal, omzet: 0, laba: 0 };
  });
}

function isPaidOrder(order) {
  return order.status !== 'cancelled' &&
    (order.paymentStatus === 'paid' || (!order.paymentStatus && order.status === 'completed'));
}

export async function getMerchantImpactReport(merchantId) {
  const chart7Hari = getLastSevenWibDays();
  const daysByDate = new Map(chart7Hari.map((day) => [day.tanggal, day]));
  const orders = await store.orders().getAll();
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
      day.laba += laba;
      sektorMap.set(sektor, (sektorMap.get(sektor) || 0) + omzet);
    }
  }

  const omzet = chart7Hari.reduce((sum, day) => sum + day.omzet, 0);
  const laba = chart7Hari.reduce((sum, day) => sum + day.laba, 0);
  const sebaranSektor = Array.from(sektorMap, ([sektor, sectorOmzet]) => ({
    sektor,
    omzet: sectorOmzet,
    persen: omzet ? Math.round((sectorOmzet / omzet) * 100) : 0,
  })).sort((a, b) => b.omzet - a.omzet);

  return {
    summary: { omzet, laba, transaksi, periode: '7hari' },
    chart7Hari,
    sebaranSektor,
  };
}
