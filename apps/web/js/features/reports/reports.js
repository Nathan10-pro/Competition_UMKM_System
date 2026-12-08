import { renderNavbar } from '../../components/navbar.js';
import { cashflowApi, curationApi } from '../../lib/api.js';
import { isLoggedIn, getRole, formatCurrency } from '../../lib/auth.js';
import { showToast } from '../../components/ui.js';

renderNavbar('reports');

const SECTOR_COLORS = ['#244b3d', '#b74932', '#efbd58', '#615b50', '#3d6b58', '#c87c55'];
const PAYMENT_LABELS = {
  cash: 'Tunai',
  qris: 'QRIS',
  transfer: 'Transfer',
};

let currentScope = 'mine';
let cachedSummary = null;
let cachedImpact = null;
let cachedCashflows = [];

function escapeHtml(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatCompactIdr(value) {
  const num = Number(value || 0);
  const abs = Math.abs(num);
  const sign = num < 0 ? '-' : '';
  const fmt = (div) => {
    const val = abs / div;
    return (val >= 100 ? Math.round(val).toString() : val.toFixed(1).replace(/\.0$/, '')).replace('.', ',');
  };
  if (abs >= 1_000_000_000_000) return `${sign}Rp ${fmt(1_000_000_000_000)} T`;
  if (abs >= 1_000_000_000) return `${sign}Rp ${fmt(1_000_000_000)} M`;
  if (abs >= 1_000_000) return `${sign}Rp ${fmt(1_000_000)} jt`;
  if (abs >= 1_000) return `${sign}Rp ${Math.round(abs / 1_000)} rb`;
  return `${sign}Rp ${Math.round(abs)}`;
}

function setKpiMoney(elId, value) {
  const el = document.getElementById(elId);
  if (!el) return;
  const num = Number(value || 0);
  const full = formatCurrency(num);
  el.textContent = Math.abs(num) >= 100_000_000 ? formatCompactIdr(num) : full;
  el.title = full;
}

const COGS_EXPENSE_CATEGORIES = new Set([
  'bahan baku',
  'hpp',
  'persediaan',
  'stok',
  'kemasan',
  'produksi',
]);

function isCogsExpense(entry) {
  if (entry?.costType === 'cogs') return true;
  if (entry?.costType === 'operating') return false;
  return COGS_EXPENSE_CATEGORIES.has(String(entry?.category || '').trim().toLowerCase());
}

function setCardSub(id, text) {
  const el = document.getElementById(id);
  if (el) el.textContent = text || '';
}

function setProfitTone(elId, value) {
  const el = document.getElementById(elId);
  if (!el) return;
  el.classList.remove('report-card__value--green', 'report-card__value--red');
  if (value === null || value === undefined) return;
  el.classList.add(Number(value) >= 0 ? 'report-card__value--green' : 'report-card__value--red');
}

function renderRevenueProfitChart(dailySeries = []) {
  const container = document.getElementById('chart-revenue-profit');
  const sub = document.getElementById('chart-revenue-sub');
  if (!container) return;

  if (!dailySeries.length) {
    container.innerHTML = '<div class="empty" style="padding:24px">Belum ada data 7 hari terakhir</div>';
    if (sub) sub.textContent = 'Belum ada transaksi';
    return;
  }

  const totalRev = dailySeries.reduce((s, d) => s + Number(d.revenue || 0), 0);
  const totalProfit = dailySeries.reduce((s, d) => s + Number(d.netProfit ?? d.profit ?? 0), 0);
  if (sub) {
    sub.textContent = `Total 7 hari: Omzet ${formatCurrency(totalRev)} · Laba Bersih ${formatCurrency(totalProfit)} (Omzet − HPP − Operasional)`;
  }

  const width = 560;
  const height = 230;
  const padLeft = 74;
  const padRight = 16;
  const padTop = 18;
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
  const zeroY = yFor(0);

  const ticks = [maxVal, maxVal / 2, 0];
  if (minVal < 0) ticks.push(minVal);

  const gridLines = ticks
    .map((tick) => {
      const y = yFor(tick);
      const isZero = tick === 0;
      return `
        <line x1="${padLeft}" y1="${y.toFixed(1)}" x2="${width - padRight}" y2="${y.toFixed(1)}"
              stroke="${isZero ? '#28251f' : 'rgba(40,37,31,0.22)'}"
              stroke-width="${isZero ? 1.4 : 1}"
              ${isZero ? '' : 'stroke-dasharray="4 4"'} />
        <text x="${padLeft - 8}" y="${(y + 4).toFixed(1)}" text-anchor="end"
              font-size="10.5" fill="#615b50" font-family="DM Sans, sans-serif">${escapeHtml(formatCompactIdr(tick))}</text>
      `;
    })
    .join('');

  const groupW = plotW / dailySeries.length;
  const barW = Math.min(20, Math.max(11, Math.floor(groupW * 0.28)));
  const gap = 4;

  const bars = dailySeries
    .map((day, i) => {
      const cx = padLeft + i * groupW + groupW / 2;
      const rev = Number(day.revenue || 0);
      const cogs = Number(day.cogs || 0);
      const ops = Number(day.operatingExpense || 0);
      const profit = Number(day.netProfit ?? day.profit ?? 0);

      const revY = yFor(rev);
      const revH = Math.max(2, Math.abs(zeroY - revY));
      const revX = cx - barW - gap / 2;

      const profitTop = profit >= 0 ? yFor(profit) : zeroY;
      const profitH = Math.max(2, Math.abs(yFor(profit) - zeroY));
      const profitX = cx + gap / 2;
      const profitFill = profit >= 0 ? '#efbd58' : '#b74932';

      const tooltip = `${day.label}: Omzet ${formatCurrency(rev)}, HPP ${formatCurrency(cogs)}, Ops ${formatCurrency(ops)}, Laba Bersih ${formatCurrency(profit)}`;

      return `
        <g>
          <title>${escapeHtml(tooltip)}</title>
          <rect x="${revX.toFixed(1)}" y="${revY.toFixed(1)}" width="${barW}" height="${revH.toFixed(1)}"
                rx="2" fill="#244b3d" stroke="#28251f" stroke-width="1" />
          <rect x="${profitX.toFixed(1)}" y="${profitTop.toFixed(1)}" width="${barW}" height="${profitH.toFixed(1)}"
                rx="2" fill="${profitFill}" stroke="#28251f" stroke-width="1" />
          <text x="${cx.toFixed(1)}" y="${height - 10}" text-anchor="middle"
                font-size="10.5" font-weight="600" fill="#28251f" font-family="DM Sans, sans-serif">${escapeHtml(day.label)}</text>
        </g>
      `;
    })
    .join('');

  container.innerHTML = `
    <svg class="chart-svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="Grafik Omzet vs Laba 7 hari terakhir">
      ${gridLines}
      ${bars}
    </svg>
  `;
}

function renderSectorBreakdown(sectors = [], scopeLabel = 'Ekosistem') {
  const donutEl = document.getElementById('chart-sector-donut');
  const listEl = document.getElementById('sector-breakdown-list');
  const subEl = document.getElementById('chart-sector-sub');
  if (!donutEl || !listEl) return;

  if (subEl) {
    subEl.textContent =
      scopeLabel === 'mine'
        ? 'Sebaran kategori produk & omzet usaha Anda'
        : 'Kontribusi omzet & UMKM lintas kategori lokal';
  }

  if (!sectors.length) {
    donutEl.innerHTML = '<div class="empty" style="padding:18px">Kosong</div>';
    listEl.innerHTML = '<p class="text-muted" style="font-size:0.85rem">Belum ada data sektor.</p>';
    return;
  }

  const totalRevenue = sectors.reduce((s, item) => s + Number(item.revenue || 0), 0);
  const totalMetric = totalRevenue > 0
    ? totalRevenue
    : sectors.reduce((s, item) => s + Number(item.productCount || 0), 0);

  const size = 160;
  const cx = size / 2;
  const cy = size / 2;
  const r = 56;
  const circ = 2 * Math.PI * r;
  let offset = 0;

  const rings = sectors
    .map((sec, idx) => {
      const value = totalRevenue > 0 ? Number(sec.revenue || 0) : Number(sec.productCount || 0);
      const frac = totalMetric > 0 ? value / totalMetric : 1 / sectors.length;
      const dash = Math.max(0, frac * circ);
      const color = SECTOR_COLORS[idx % SECTOR_COLORS.length];
      const circle = `
        <circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${color}" stroke-width="24"
                stroke-dasharray="${dash.toFixed(2)} ${(circ - dash).toFixed(2)}"
                stroke-dashoffset="${(-offset).toFixed(2)}"
                transform="rotate(-90 ${cx} ${cy})">
          <title>${escapeHtml(sec.sector)}: ${sec.sharePct}% (${formatCurrency(sec.revenue)})</title>
        </circle>
      `;
      offset += dash;
      return circle;
    })
    .join('');

  donutEl.innerHTML = `
    <svg width="160" height="160" viewBox="0 0 ${size} ${size}" role="img" aria-label="Donat sebaran sektor UMKM">
      <circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="#ecdfca" stroke-width="24" />
      ${rings}
      <circle cx="${cx}" cy="${cy}" r="43" fill="#f7f1e6" stroke="#28251f" stroke-width="1.2" />
      <text x="${cx}" y="${cy - 4}" text-anchor="middle" font-size="16" font-weight="700" fill="#28251f" font-family="Fraunces, serif">
        ${sectors.length}
      </text>
      <text x="${cx}" y="${cy + 14}" text-anchor="middle" font-size="10" font-weight="600" fill="#615b50" font-family="DM Sans, sans-serif">
        Sektor
      </text>
    </svg>
  `;

  listEl.innerHTML = sectors
    .map((sec, idx) => {
      const color = SECTOR_COLORS[idx % SECTOR_COLORS.length];
      const pct = Math.min(100, Math.max(0, Number(sec.sharePct || 0)));
      return `
        <div class="sector-item">
          <div class="sector-item__top">
            <span class="sector-item__name">
              <span class="chart-swatch" style="background:${color}"></span>
              ${escapeHtml(sec.sector)}
            </span>
            <span><strong>${pct}%</strong> · ${escapeHtml(formatCompactIdr(sec.revenue))}</span>
          </div>
          <div class="sector-item__meta">${sec.umkmCount} UMKM · ${sec.productCount} produk</div>
          <div class="sector-bar">
            <div class="sector-bar__fill" style="width:${pct}%;background:${color}"></div>
          </div>
        </div>
      `;
    })
    .join('');
}

function renderPaymentStrip(paymentBreakdown) {
  const strip = document.getElementById('payment-breakdown-strip');
  if (!strip) return;

  if (!paymentBreakdown) {
    strip.style.display = 'none';
    return;
  }

  const cash = paymentBreakdown.cash || { count: 0, amount: 0 };
  const qris = paymentBreakdown.qris || { count: 0, amount: 0 };
  const transfer = paymentBreakdown.transfer || { count: 0, amount: 0 };

  strip.style.display = 'flex';
  strip.innerHTML = `
    <strong>Metode Pembayaran Penjualan:</strong>
    <span class="badge badge--neutral">Tunai: ${cash.count}x (${formatCurrency(cash.amount)})</span>
    <span class="badge badge--primary">QRIS: ${qris.count}x (${formatCurrency(qris.amount)})</span>
    ${transfer.count > 0 ? `<span class="badge badge--info">Transfer: ${transfer.count}x (${formatCurrency(transfer.amount)})</span>` : ''}
  `;
}

function renderCashflowTable(items) {
  const tbody = document.getElementById('cashflow-body');
  if (!tbody) return;

  if (!items.length) {
    tbody.innerHTML = '<tr><td colspan="5" class="text-center text-muted">Belum ada data</td></tr>';
    return;
  }

  tbody.innerHTML = items
    .map((c) => {
      const isVoided = c.voided === true;
      const payBadge = c.paymentMethod
        ? ` <span class="badge badge--info">${escapeHtml(PAYMENT_LABELS[c.paymentMethod] || c.paymentMethod)}</span>`
        : '';
      const costTypeBadge =
        c.type === 'expense'
          ? ` <span class="badge badge--neutral">${isCogsExpense(c) ? 'HPP/Bahan' : 'Operasional'}</span>`
          : '';
      const statusBadge = isVoided
        ? '<span class="badge badge--danger">Dibatalkan</span>'
        : `<span class="badge ${c.type === 'income' ? 'badge--success' : 'badge--danger'}">${c.type === 'income' ? 'Masuk' : 'Keluar'}</span>`;

      return `
        <tr class="${isVoided ? 'cashflow-row--voided' : ''}">
          <td>${new Date(c.createdAt).toLocaleDateString('id-ID')}</td>
          <td>${statusBadge}${payBadge}${costTypeBadge}</td>
          <td>${escapeHtml(c.category)}</td>
          <td>${escapeHtml(c.description)}${isVoided && c.voidReason ? ` <small class="text-muted">(${escapeHtml(c.voidReason)})</small>` : ''}</td>
          <td class="font-medium ${isVoided ? 'cashflow-amount--voided' : ''}" style="${isVoided ? '' : `color:${c.type === 'income' ? 'var(--color-success)' : 'var(--color-danger)'}`}">
            ${c.type === 'income' ? '+' : '−'}${formatCurrency(c.amount)}
          </td>
        </tr>
      `;
    })
    .join('');
}

function applyScopeView() {
  const isMerchant = isLoggedIn() && getRole() === 'merchant';

  if (!isMerchant || currentScope === 'ecosystem') {
    const impact = cachedImpact || {};
    const ecoNetProfit = impact.totalNetProfit ?? impact.totalProfit ?? 0;

    document.getElementById('r-label-1').textContent = 'Total Omzet Ekosistem';
    document.getElementById('r-label-2').textContent = 'Laba Bersih Ekosistem';
    document.getElementById('r-label-3').textContent = 'Total Pesanan';
    document.getElementById('r-label-4').textContent = 'Rata-rata Margin';

    setKpiMoney('r-income', impact.totalRevenue || 0);
    setCardSub(
      'r-sub-1',
      `HPP ${formatCompactIdr(impact.totalCogs || 0)} · Ops ${formatCompactIdr(impact.totalOperatingExpense || 0)}`
    );

    setKpiMoney('r-expense', ecoNetProfit);
    setProfitTone('r-expense', ecoNetProfit);
    setCardSub(
      'r-sub-2',
      `Laba kotor ${formatCompactIdr(impact.totalGrossProfit || 0)} · ${impact.activeUmkms || 0} UMKM`
    );

    setProfitTone('r-balance', null);
    document.getElementById('r-balance').textContent = `${impact.totalOrders || 0} Order`;
    setCardSub('r-sub-3', `${impact.totalProducts || 0} produk terdaftar`);

    const marginEl = document.getElementById('r-count');
    if (impact.marginProductCount === 0) {
      marginEl.textContent = '–';
      marginEl.title = 'Isi HPP produk di Hub UMKM untuk menghitung margin';
      setCardSub('r-sub-4', 'Belum ada produk ber-HPP');
    } else {
      marginEl.textContent = `${impact.avgMarginPct ?? 0}%`;
      marginEl.title = `Rata-rata margin dari ${impact.marginProductCount || 0} produk`;
      setCardSub('r-sub-4', `${impact.marginProductCount || 0} produk ber-HPP`);
    }

    renderRevenueProfitChart(impact.dailySeries || []);
    renderSectorBreakdown(impact.sectorBreakdown || [], 'ecosystem');
    renderPaymentStrip(isMerchant ? cachedSummary?.paymentBreakdown : null);
    return;
  }

  const summary = cachedSummary || {};
  const totalEconomicCost = (summary.cogs || 0) + (summary.operatingExpense || 0);
  const myNetProfit = summary.netProfit ?? 0;

  document.getElementById('r-label-1').textContent = 'Total Omzet';
  document.getElementById('r-label-2').textContent = 'HPP & Operasional';
  document.getElementById('r-label-3').textContent = 'Laba Bersih';
  document.getElementById('r-label-4').textContent = 'Transaksi Aktif';

  setKpiMoney('r-income', summary.income || 0);
  setCardSub('r-sub-1', `Laba kotor ${formatCompactIdr(summary.grossProfit || 0)}`);

  const expEl = document.getElementById('r-expense');
  expEl.classList.remove('report-card__value--green');
  expEl.classList.add('report-card__value--red');
  setKpiMoney('r-expense', totalEconomicCost);
  setCardSub(
    'r-sub-2',
    `HPP ${formatCompactIdr(summary.cogs || 0)} · Ops ${formatCompactIdr(summary.operatingExpense || 0)}`
  );

  setKpiMoney('r-balance', myNetProfit);
  setProfitTone('r-balance', myNetProfit);
  setCardSub('r-sub-3', `Saldo kas ${formatCompactIdr(summary.balance || 0)}`);

  document.getElementById('r-count').textContent = String(summary.totalTransactions || 0);
  setCardSub('r-sub-4', `Kas keluar ${formatCompactIdr(summary.expense || 0)}`);

  renderPaymentStrip(summary.paymentBreakdown);
  renderRevenueProfitChart(summary.dailySeries || []);
  renderSectorBreakdown(
    summary.sectorBreakdown?.length ? summary.sectorBreakdown : cachedImpact?.sectorBreakdown || [],
    'mine'
  );
}

async function loadReports() {
  const isMerchant = isLoggedIn() && getRole() === 'merchant';

  try {
    const impactRes = await cashflowApi.impact();
    cachedImpact = impactRes.data;
  } catch (err) {
    showToast(err.message || 'Gagal memuat ringkasan dampak', 'error');
  }

  if (!isMerchant) {
    document.getElementById('merchant-only-note').style.display = 'block';
    document.getElementById('cashflow-body').innerHTML =
      '<tr><td colspan="5" class="text-center text-muted">Login sebagai merchant untuk melihat rincian cashflow pribadi</td></tr>';
    applyScopeView();
    return;
  }

  document.getElementById('report-scope-bar').style.display = 'flex';
  document.querySelectorAll('[data-scope]').forEach((btn) => {
    btn.addEventListener('click', () => {
      currentScope = btn.dataset.scope || 'mine';
      document.querySelectorAll('[data-scope]').forEach((b) => {
        b.classList.toggle('is-active', b === btn);
      });
      applyScopeView();
    });
  });

  try {
    const [summaryRes, listRes] = await Promise.all([cashflowApi.summary(), cashflowApi.list()]);
    cachedSummary = summaryRes.data;
    cachedCashflows = listRes.data || [];
    applyScopeView();
    renderCashflowTable(cachedCashflows);
  } catch (err) {
    showToast(err.message, 'error');
  }
}

async function loadCuration() {
  if (getRole() !== 'curator') return;

  document.getElementById('curation-section').style.display = 'block';
  try {
    const { data } = await curationApi.merchants();
    const tbody = document.getElementById('curation-body');
    tbody.innerHTML = data
      .map(
        (m) => `
      <tr>
        <td class="font-medium">${escapeHtml(m.businessName)}</td>
        <td>${escapeHtml(m.city)}</td>
        <td>${escapeHtml(m.category)}</td>
        <td>
          <span class="badge ${m.verified ? 'badge--success' : 'badge--warning'}">
            ${m.verified ? 'Terverifikasi' : 'Belum'}
          </span>
        </td>
        <td>
          <button class="btn btn--sm ${m.verified ? 'btn--outline' : 'btn--primary'}" data-verify="${escapeHtml(m.id)}" data-val="${!m.verified}">
            ${m.verified ? 'Cabut' : 'Verifikasi'}
          </button>
        </td>
      </tr>
    `
      )
      .join('');

    tbody.querySelectorAll('[data-verify]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        try {
          await curationApi.verify(btn.dataset.verify, btn.dataset.val === 'true');
          showToast('Status diperbarui', 'success');
          loadCuration();
        } catch (err) {
          showToast(err.message, 'error');
        }
      });
    });
  } catch (err) {
    showToast(err.message, 'error');
  }
}

loadReports();
loadCuration();
