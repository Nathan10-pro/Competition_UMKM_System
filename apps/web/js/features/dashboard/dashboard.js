import { renderNavbar } from '../../components/navbar.js';
import { cashflowApi, ordersApi, productsApi } from '../../lib/api.js';
import {
  requireAuth,
  formatCurrency,
  getUser,
  getMerchantProfile,
  resolveDisplayName,
  syncCurrentUserProfile,
} from '../../lib/auth.js';
import { showToast, openModal, closeModal, setupModalClose } from '../../components/ui.js';
import { escapeHtml } from '../../lib/stock-ui.js';

if (!requireAuth(['merchant'])) throw new Error('auth required');

renderNavbar('dashboard');
setupModalClose();

const PAYMENT_LABELS = {
  cash: 'Tunai',
  qris: 'QRIS',
  debt: 'Hutang',
  transfer: 'Transfer',
};

const PAYMENT_STATUS_META = {
  PAID: { label: 'Lunas', badge: 'badge--success' },
  UNPAID: { label: 'Hutang Belum Lunas', badge: 'badge--danger' },
  PENDING: { label: 'Menunggu Pembayaran QRIS', badge: 'badge--warning' },
  VERIFYING: { label: 'Pembayaran Sedang Diverifikasi', badge: 'badge--info' },
  EXPIRED: { label: 'Pembayaran Kedaluwarsa', badge: 'badge--danger' },
  FAILED: { label: 'Pembayaran Gagal', badge: 'badge--danger' },
  CANCELLED: { label: 'Transaksi Dibatalkan', badge: 'badge--neutral' },
};

let allOrders = [];
let allProducts = [];
let summaryData = null;

function renderGreeting(user = getUser(), firebaseUser = null) {
  const el = document.getElementById('dash-greeting');
  if (!el) return;
  const name = resolveDisplayName(user, firebaseUser);
  el.textContent = name ? `Selamat datang kembali, ${name}` : 'Selamat datang kembali';
}

function normalizeWhatsAppPhone(rawPhone) {
  let digits = String(rawPhone || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('0')) {
    digits = '62' + digits.slice(1);
  } else if (digits.startsWith('8')) {
    digits = '62' + digits;
  }
  return digits.length >= 10 ? digits : '';
}

function getPaymentStatusMeta(order) {
  if (order.status === 'cancelled' || order.paymentStatus === 'CANCELLED') {
    return PAYMENT_STATUS_META.CANCELLED;
  }
  const key = String(order.paymentStatus || (order.paymentMethod === 'debt' ? 'UNPAID' : 'PAID')).toUpperCase();
  return PAYMENT_STATUS_META[key] || { label: key, badge: 'badge--neutral' };
}

function formatDateTimeId(iso) {
  if (!iso) return '-';
  return new Date(iso).toLocaleDateString('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function renderChart(dailySeries = []) {
  const container = document.getElementById('dash-chart');
  const sub = document.getElementById('chart-sub');
  if (!container) return;

  if (!dailySeries.length) {
    container.innerHTML = '<div class="empty" style="padding:28px">Belum ada data transaksi 7 hari terakhir</div>';
    if (sub) sub.textContent = 'Belum ada transaksi tercatat dalam 7 hari terakhir';
    return;
  }

  const totalRev = dailySeries.reduce((s, d) => s + Number(d.revenue || 0), 0);
  const totalProfit = dailySeries.reduce((s, d) => s + Number(d.netProfit ?? d.profit ?? 0), 0);
  if (sub) {
    sub.textContent = `Total 7 hari: Omzet ${formatCurrency(totalRev)} · Laba Bersih ${formatCurrency(totalProfit)}`;
  }

  const width = 620;
  const height = 240;
  const padLeft = 74;
  const padRight = 18;
  const padTop = 20;
  const padBottom = 34;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const maxVal = Math.max(
    100_000,
    ...dailySeries.map((d) =>
      Math.max(Number(d.revenue || 0), Math.abs(Number(d.netProfit ?? d.profit ?? 0)))
    )
  );
  const minVal = Math.min(0, ...dailySeries.map((d) => Number(d.netProfit ?? d.profit ?? 0)));
  const range = Math.max(1, maxVal - minVal);
  const yFor = (val) => padTop + ((maxVal - val) / range) * plotH;
  const xFor = (idx) =>
    dailySeries.length === 1
      ? padLeft + plotW / 2
      : padLeft + (idx / (dailySeries.length - 1)) * plotW;
  const zeroY = yFor(0);

  const ticks = [maxVal, maxVal / 2, 0];
  if (minVal < 0) ticks.push(minVal);

  const gridLines = ticks
    .map((tick) => {
      const y = yFor(tick);
      const label = tick === 0 ? 'Rp 0' : `${Math.round(tick / 1000)}rb`;
      return `
        <line x1="${padLeft}" y1="${y}" x2="${width - padRight}" y2="${y}" stroke="rgba(40,37,31,0.1)" stroke-dasharray="3 3" />
        <text x="${padLeft - 8}" y="${y + 4}" text-anchor="end" font-size="11" fill="#615b50">${label}</text>
      `;
    })
    .join('');

  const revPts = dailySeries.map((d, i) => [xFor(i), yFor(Number(d.revenue || 0))]);
  const profPts = dailySeries.map((d, i) => [xFor(i), yFor(Number(d.netProfit ?? d.profit ?? 0))]);

  const toPath = (pts) => pts.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
  const areaRev = `${toPath(revPts)} L${revPts[revPts.length - 1][0].toFixed(1)},${zeroY.toFixed(1)} L${revPts[0][0].toFixed(1)},${zeroY.toFixed(1)} Z`;

  const dotsAndLabels = dailySeries
    .map((d, i) => {
      const rx = revPts[i][0];
      const ry = revPts[i][1];
      const py = profPts[i][1];
      const tip = `${d.label}: Omzet ${formatCurrency(d.revenue)} · Laba ${formatCurrency(d.netProfit ?? d.profit ?? 0)}`;
      return `
        <g>
          <title>${escapeHtml(tip)}</title>
          <circle cx="${rx.toFixed(1)}" cy="${ry.toFixed(1)}" r="4.5" fill="#244b3d" stroke="#fffaf0" stroke-width="1.5" />
          <circle cx="${rx.toFixed(1)}" cy="${py.toFixed(1)}" r="4" fill="#efbd58" stroke="#28251f" stroke-width="1.2" />
          <text x="${rx.toFixed(1)}" y="${height - 10}" text-anchor="middle" font-size="11" fill="#615b50">${escapeHtml(d.label || d.date)}</text>
        </g>
      `;
    })
    .join('');

  container.innerHTML = `
    <svg viewBox="0 0 ${width} ${height}" width="100%" style="display:block;overflow:visible" role="img" aria-label="Grafik Omzet vs Laba Bersih 7 Hari Terakhir">
      ${gridLines}
      <line x1="${padLeft}" y1="${zeroY}" x2="${width - padRight}" y2="${zeroY}" stroke="rgba(40,37,31,0.28)" />
      <path d="${areaRev}" fill="rgba(36, 75, 61, 0.12)" />
      <path d="${toPath(revPts)}" fill="none" stroke="#244b3d" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" />
      <path d="${toPath(profPts)}" fill="none" stroke="#efbd58" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" />
      ${dotsAndLabels}
    </svg>
  `;
}

function renderKpis(summary) {
  const omzet = Number(summary.income || 0);
  const piutang = Number(summary.outstandingReceivables || 0);
  const hpp = Number(summary.cogs || 0);
  const ops = Number(summary.operatingExpense || 0);
  const totalCost = hpp + ops;
  const netProfit = Number(summary.netProfit || 0);
  const balance = Number(summary.balance || 0);
  const paidCount = Number(summary.paidOrdersCount || 0);
  const unpaidDebtCount = Number(summary.unpaidDebtCount || 0);

  document.getElementById('kpi-omzet').textContent = formatCurrency(omzet);
  document.getElementById('kpi-omzet-sub').textContent =
    piutang > 0
      ? `Ditambah piutang belum lunas ${formatCurrency(piutang)}`
      : 'Pemasukan dari penjualan yang sudah lunas';

  document.getElementById('kpi-cost').textContent = formatCurrency(totalCost);
  document.getElementById('kpi-cost-sub').textContent = `HPP ${formatCurrency(hpp)} · Ops ${formatCurrency(ops)}`;

  const profitEl = document.getElementById('kpi-profit');
  profitEl.textContent = formatCurrency(netProfit);
  profitEl.className = `report-card__value ${netProfit >= 0 ? 'report-card__value--green' : 'report-card__value--red'}`;
  document.getElementById('kpi-profit-sub').textContent = `Saldo kas diterima: ${formatCurrency(balance)}`;

  document.getElementById('kpi-trx').textContent = String(allOrders.length);
  document.getElementById('kpi-trx-sub').textContent =
    unpaidDebtCount > 0
      ? `${paidCount} lunas · ${unpaidDebtCount} hutang belum lunas`
      : `${paidCount} transaksi lunas`;
}

function renderProductSummary(summary) {
  const ps = summary.productSummary || {};
  document.getElementById('prod-total').textContent = String(ps.total ?? allProducts.length);
  document.getElementById('prod-low').textContent = String(ps.lowStock ?? 0);
  document.getElementById('prod-empty').textContent = String(ps.emptyStock ?? 0);

  const listEl = document.getElementById('prod-summary-list');
  const attention = allProducts
    .filter((p) => Number(p.stock || 0) <= Number(p.minStockAlert ?? 5))
    .slice(0, 3);
  const top = ps.topProducts || [];

  const rows = [];
  for (const item of top.slice(0, 3)) {
    const prod = allProducts.find((p) => p.id === item.productId);
    rows.push(`
      <a href="./umkm.html?product=${encodeURIComponent(item.productId)}" class="dash-list-item" style="text-decoration:none">
        <div>
          <div class="dash-list-item__title">${escapeHtml(item.name)}</div>
          <div class="dash-list-item__sub">Terjual ${item.quantity} unit${prod ? ` · Stok sisa ${prod.stock}` : ''}</div>
        </div>
        <div class="dash-list-item__val">${formatCurrency(item.revenue)}</div>
      </a>
    `);
  }

  for (const prod of attention) {
    if (top.some((t) => t.productId === prod.id)) continue;
    const isEmpty = Number(prod.stock || 0) <= 0;
    rows.push(`
      <a href="./umkm.html?product=${encodeURIComponent(prod.id)}" class="dash-list-item" style="text-decoration:none">
        <div>
          <div class="dash-list-item__title">${escapeHtml(prod.name)}</div>
          <div class="dash-list-item__sub">${isEmpty ? 'Stok habis' : 'Stok menipis'}</div>
        </div>
        <span class="badge ${isEmpty ? 'badge--danger' : 'badge--warning'}">${prod.stock} ${escapeHtml(prod.unit || 'pcs')}</span>
      </a>
    `);
  }

  listEl.innerHTML = rows.length
    ? rows.join('')
    : '<div class="empty" style="padding:18px">Belum ada produk atau penjualan tercatat.</div>';
}

function renderDebtSummary(summary) {
  document.getElementById('debt-total').textContent = formatCurrency(summary.outstandingReceivables || 0);
  document.getElementById('debt-customers').textContent = String(summary.debtCustomerCount || 0);

  const debtOrders = allOrders.filter(
    (o) => o.paymentMethod === 'debt' && o.paymentStatus === 'UNPAID' && o.status !== 'cancelled'
  );
  const listEl = document.getElementById('debt-list');

  if (!debtOrders.length) {
    listEl.innerHTML = '<div class="empty" style="padding:18px">Tidak ada piutang pelanggan yang belum dibayar.</div>';
    return;
  }

  listEl.innerHTML = debtOrders
    .slice(0, 6)
    .map((o) => {
      const itemsText = (o.items || []).map((i) => `${i.name} x${i.quantity}`).join(', ');
      return `
        <button type="button" class="dash-list-item" data-open-order="${escapeHtml(o.id)}">
          <div>
            <div class="dash-list-item__title">${escapeHtml(o.customerName || 'Pelanggan')} · <span style="font-weight:500;color:var(--muted)">${escapeHtml(o.transactionCode || o.id)}</span></div>
            <div class="dash-list-item__sub">${escapeHtml(o.customerPhone || '-')} · ${escapeHtml(itemsText)}</div>
          </div>
          <div style="text-align:right">
            <div class="dash-list-item__val" style="color:var(--primary)">${formatCurrency(o.total)}</div>
            <span class="badge badge--danger" style="margin-top:4px">Belum Lunas</span>
          </div>
        </button>
      `;
    })
    .join('');

  listEl.querySelectorAll('[data-open-order]').forEach((btn) => {
    btn.addEventListener('click', () => openTransactionDetail(btn.dataset.openOrder));
  });
}

function filterOrders() {
  const q = document.getElementById('filter-search').value.trim().toLowerCase();
  const method = document.getElementById('filter-method').value;
  const status = document.getElementById('filter-status').value;
  const period = document.getElementById('filter-period').value;

  const now = Date.now();
  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);

  return allOrders.filter((o) => {
    if (q) {
      const hay = `${o.transactionCode || ''} ${o.customerName || ''} ${o.customerPhone || ''} ${(o.items || []).map((i) => i.name).join(' ')}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    if (method && o.paymentMethod !== method) return false;
    if (status) {
      const metaStatus = o.status === 'cancelled' ? 'CANCELLED' : String(o.paymentStatus || 'PAID').toUpperCase();
      if (metaStatus !== status) return false;
    }
    if (period !== 'all') {
      const ts = Date.parse(o.createdAt);
      if (period === 'today' && ts < startOfToday.getTime()) return false;
      if (period === '7d' && ts < now - 7 * 86400000) return false;
      if (period === '30d' && ts < now - 30 * 86400000) return false;
    }
    return true;
  });
}

function renderSalesTable() {
  const tbody = document.getElementById('sales-table-body');
  const filtered = filterOrders();

  const receivedTotal = filtered
    .filter((o) => o.status !== 'cancelled' && String(o.paymentStatus || 'PAID').toUpperCase() === 'PAID')
    .reduce((s, o) => s + Number(o.total || 0), 0);
  const unpaidTotal = filtered
    .filter((o) => o.status !== 'cancelled' && o.paymentMethod === 'debt' && o.paymentStatus === 'UNPAID')
    .reduce((s, o) => s + Number(o.total || 0), 0);

  document.getElementById('history-summary').textContent =
    `${filtered.length} transaksi · Pemasukan diterima ${formatCurrency(receivedTotal)} · Piutang belum dibayar ${formatCurrency(unpaidTotal)}`;

  if (!filtered.length) {
    tbody.innerHTML = '<tr><td colspan="7" class="text-center text-muted" style="padding:24px">Belum ada transaksi yang sesuai filter.</td></tr>';
    return;
  }

  tbody.innerHTML = filtered
    .map((o) => {
      const statusMeta = getPaymentStatusMeta(o);
      const itemsText = (o.items || []).map((i) => `${i.name} x${i.quantity}`).join(', ');
      return `
        <tr data-order-row="${escapeHtml(o.id)}" style="cursor:pointer" tabindex="0">
          <td style="white-space:nowrap">${formatDateTimeId(o.createdAt)}</td>
          <td><strong>${escapeHtml(o.transactionCode || o.id)}</strong></td>
          <td>${escapeHtml(o.customerName || 'Pelanggan Umum')}</td>
          <td style="max-width:240px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${escapeHtml(itemsText)}</td>
          <td>${escapeHtml(PAYMENT_LABELS[o.paymentMethod] || o.paymentMethod || 'Tunai')}</td>
          <td style="font-weight:700">${formatCurrency(o.total)}</td>
          <td><span class="badge ${statusMeta.badge}">${escapeHtml(statusMeta.label)}</span></td>
        </tr>
      `;
    })
    .join('');

  tbody.querySelectorAll('[data-order-row]').forEach((row) => {
    const open = () => openTransactionDetail(row.dataset.orderRow);
    row.addEventListener('click', open);
    row.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        open();
      }
    });
  });
}

function openTransactionDetail(orderId) {
  const order = allOrders.find((o) => o.id === orderId);
  if (!order) return;

  const merchant = getMerchantProfile();
  const storeName = merchant?.businessName || 'KaryaLoka UMKM';
  const statusMeta = getPaymentStatusMeta(order);
  const isUnpaidDebt = order.paymentMethod === 'debt' && order.paymentStatus === 'UNPAID' && order.status !== 'cancelled';
  const waPhone = normalizeWhatsAppPhone(order.customerPhone);
  const waMessage = `Halo, kami ingin mengingatkan mengenai transaksi di toko ${storeName} sebesar ${formatCurrency(order.total)}. Silakan hubungi kami apabila ingin melakukan pembayaran. Terima kasih.`;
  const waHref = waPhone ? `https://wa.me/${waPhone}?text=${encodeURIComponent(waMessage)}` : '';

  const body = document.getElementById('trx-detail-body');
  document.getElementById('trx-detail-title').textContent =
    order.paymentMethod === 'debt' ? 'Detail Transaksi Hutang' : 'Detail Transaksi Penjualan';

  body.innerHTML = `
    <div style="display:grid;gap:12px;font-size:0.92rem">
      <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;padding:12px;background:var(--bg);border-radius:10px;border:1px solid var(--edge)">
        <div>
          <div style="font-size:0.78rem;color:var(--muted)">Kode Transaksi</div>
          <strong style="font-size:1.05rem">${escapeHtml(order.transactionCode || order.id)}</strong>
        </div>
        <span class="badge ${statusMeta.badge}">${escapeHtml(statusMeta.label)}</span>
      </div>

      <div class="trx-detail-grid">
        <div><small style="color:var(--muted);display:block">Pelanggan</small><strong>${escapeHtml(order.customerName || 'Pelanggan Umum')}</strong></div>
        <div><small style="color:var(--muted);display:block">Nomor WhatsApp</small><strong>${escapeHtml(order.customerPhone || '-')}</strong></div>
        <div><small style="color:var(--muted);display:block">Tanggal Transaksi</small><strong>${formatDateTimeId(order.createdAt)}</strong></div>
        <div><small style="color:var(--muted);display:block">Metode Pembayaran</small><strong>${escapeHtml(PAYMENT_LABELS[order.paymentMethod] || order.paymentMethod)}</strong></div>
        ${order.debtSettledAt ? `<div><small style="color:var(--muted);display:block">Tanggal Pelunasan</small><strong>${formatDateTimeId(order.debtSettledAt)} (${escapeHtml(PAYMENT_LABELS[order.debtSettlementMethod] || 'Tunai')})</strong></div>` : ''}
      </div>

      <div style="border-top:1px dashed var(--edge);padding-top:10px">
        <strong style="display:block;margin-bottom:6px">Daftar Produk</strong>
        ${(order.items || [])
          .map(
            (item) => `
          <div style="display:flex;justify-content:space-between;padding:4px 0">
            <span>${escapeHtml(item.name)} &times; ${item.quantity}</span>
            <strong>${formatCurrency(item.subtotal)}</strong>
          </div>
        `
          )
          .join('')}
        <div style="display:flex;justify-content:space-between;padding-top:8px;margin-top:8px;border-top:1px solid var(--edge);font-size:1.02rem">
          <strong>Total Tagihan</strong>
          <strong style="color:var(--forest)">${formatCurrency(order.total)}</strong>
        </div>
      </div>

      ${order.note ? `<div style="padding:10px;background:var(--bg);border-radius:8px;font-size:0.85rem"><strong>Catatan:</strong> ${escapeHtml(order.note)}</div>` : ''}

      ${
        isUnpaidDebt
          ? `
        <div style="padding:12px;background:rgba(36,75,61,0.06);border:1px solid var(--edge);border-radius:10px;display:grid;gap:10px">
          <label class="form-label" for="settle-method" style="margin:0">Metode Pembayaran Pelunasan</label>
          <select class="form-select" id="settle-method">
            <option value="cash">Tunai</option>
            <option value="qris">QRIS</option>
            <option value="transfer">Transfer</option>
          </select>
          <div style="display:flex;flex-wrap:wrap;gap:8px">
            ${
              waHref
                ? `<a href="${waHref}" target="_blank" rel="noopener noreferrer" class="btn btn--outline btn--sm">Hubungi via WhatsApp</a>`
                : `<button type="button" class="btn btn--outline btn--sm" disabled title="Nomor WhatsApp tidak valid">Nomor WhatsApp Tidak Valid</button>`
            }
            <button type="button" class="btn btn--primary btn--sm" id="btn-settle-debt">Tandai Sudah Dibayar</button>
          </div>
        </div>
      `
          : ''
      }

      <div style="display:flex;justify-content:flex-end;gap:8px;padding-top:6px">
        <button type="button" class="btn btn--outline btn--sm" id="btn-print-receipt">Cetak Struk</button>
        <button type="button" class="btn btn--outline btn--sm" data-close-modal="modal-trx-detail">Tutup</button>
      </div>
    </div>
  `;

  body.querySelectorAll('[data-close-modal]').forEach((b) =>
    b.addEventListener('click', () => closeModal('modal-trx-detail'))
  );

  document.getElementById('btn-print-receipt')?.addEventListener('click', () => {
    window.print();
  });

  document.getElementById('btn-settle-debt')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    const settlementMethod = document.getElementById('settle-method')?.value || 'cash';
    btn.disabled = true;
    btn.textContent = 'Memproses…';
    try {
      await ordersApi.settleDebt(order.id, { settlementMethod });
      showToast('Hutang berhasil ditandai lunas dan dicatat ke cashflow', 'success');
      closeModal('modal-trx-detail');
      await loadDashboard();
    } catch (err) {
      showToast(err.message || 'Gagal melunasi hutang', 'error');
      btn.disabled = false;
      btn.textContent = 'Tandai Sudah Dibayar';
    }
  });

  openModal('modal-trx-detail');
}

function renderDashboardError(message) {
  const errMsg = escapeHtml(message || 'Gagal memuat data dashboard.');
  const errorBox = `
    <div class="empty" style="padding:24px">
      <p style="margin-bottom:10px;color:var(--primary);font-weight:600">${errMsg}</p>
      <button type="button" class="btn btn--outline btn--sm" data-retry-dashboard>Muat Ulang</button>
    </div>
  `;
  const chart = document.getElementById('dash-chart');
  const prodList = document.getElementById('prod-summary-list');
  const debtList = document.getElementById('debt-list');
  const salesBody = document.getElementById('sales-table-body');
  const chartSub = document.getElementById('chart-sub');

  if (chart) chart.innerHTML = errorBox;
  if (chartSub) chartSub.textContent = 'Gagal memuat grafik 7 hari terakhir';
  if (prodList) prodList.innerHTML = errorBox;
  if (debtList) debtList.innerHTML = errorBox;
  if (salesBody) {
    salesBody.innerHTML = `<tr><td colspan="7" class="text-center" style="padding:24px"><span style="color:var(--primary);font-weight:600">${errMsg}</span> <button type="button" class="btn btn--outline btn--sm" data-retry-dashboard style="margin-left:8px">Muat Ulang</button></td></tr>`;
  }

  document.querySelectorAll('[data-retry-dashboard]').forEach((btn) => {
    btn.addEventListener('click', loadDashboard);
  });
}

async function loadDashboard() {
  try {
    const user = getUser();
    const [summaryRes, ordersRes, productsRes] = await Promise.all([
      cashflowApi.summary(),
      ordersApi.list(),
      productsApi.list({ merchantId: user.id, limit: 100 }),
    ]);

    summaryData = summaryRes.data || {};
    allOrders = ordersRes.data || [];
    allProducts = productsRes.data || [];

    renderKpis(summaryData);
    renderChart(summaryData.dailySeries || []);
    renderProductSummary(summaryData);
    renderDebtSummary(summaryData);
    renderSalesTable();
  } catch (err) {
    renderDashboardError(err.message);
    showToast(err.message || 'Gagal memuat dashboard', 'error');
  }
}

document.getElementById('filter-search')?.addEventListener('input', renderSalesTable);
document.getElementById('filter-method')?.addEventListener('change', renderSalesTable);
document.getElementById('filter-status')?.addEventListener('change', renderSalesTable);
document.getElementById('filter-period')?.addEventListener('change', renderSalesTable);

document.getElementById('btn-add-expense')?.addEventListener('click', () => openModal('modal-expense'));
document.getElementById('form-expense')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const btn = document.getElementById('btn-save-expense');
  btn.disabled = true;
  btn.textContent = 'Menyimpan…';
  try {
    await cashflowApi.create({
      type: 'expense',
      category: document.getElementById('exp-category').value,
      amount: Number(document.getElementById('exp-amount').value),
      description: document.getElementById('exp-desc').value.trim(),
    });
    showToast('Pengeluaran berhasil dicatat', 'success');
    e.target.reset();
    closeModal('modal-expense');
    await loadDashboard();
  } catch (err) {
    showToast(err.message || 'Gagal menyimpan pengeluaran', 'error');
  } finally {
    btn.disabled = false;
    btn.textContent = 'Simpan Pengeluaran';
  }
});

// Tampilkan sapaan segera dari sesi, lalu sinkronkan profil terbaru dari server
renderGreeting();
syncCurrentUserProfile().then(({ user, firebaseUser }) => {
  renderGreeting(user, firebaseUser);
  renderNavbar('dashboard');
});
loadDashboard();
