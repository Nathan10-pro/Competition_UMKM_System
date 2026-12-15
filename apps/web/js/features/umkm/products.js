import { renderNavbar } from '../../components/navbar.js';
import { productsApi, ordersApi, merchantsApi } from '../../lib/api.js';
import { requireAuth, formatCurrency, getUser } from '../../lib/auth.js';
import { showToast, openModal, closeModal, setupModalClose } from '../../components/ui.js';
import { icon } from '../../components/icons.js';
import { getSampleImageForCategory, resolveProductImageUrl } from '../../lib/sample-images.js';
import { escapeHtml, formatStockPill } from '../../lib/stock-ui.js';
import { openQrisPaymentModal } from '../../components/qris-modal.js';

if (!requireAuth(['merchant'])) throw new Error('auth required');

const WEB_BASE = new URL('../../../', import.meta.url);

renderNavbar('umkm');
setupModalClose();

const myStorefrontLink = document.getElementById('btn-my-storefront');
if (myStorefrontLink) {
  myStorefrontLink.href = `./store.html?id=${encodeURIComponent(getUser().id)}`;
}

let myProducts = [];
let myOrders = [];
let posCart = [];
let posPaymentMethod = 'cash';
let showLowStockOnly = false;
let lastHppCalc = { hpp: 0, sell: 0, margin: 30 };

const ORDER_STATUS_LABEL = {
  pending: 'Menunggu',
  confirmed: 'Dikonfirmasi',
  processing: 'Diproses',
  shipped: 'Dikirim',
  completed: 'Selesai',
  cancelled: 'Dibatalkan',
};

const ORDER_STATUS_BADGE = {
  pending: 'badge--warning',
  confirmed: 'badge--info',
  processing: 'badge--info',
  shipped: 'badge--info',
  completed: 'badge--success',
  cancelled: 'badge--danger',
};

const PAYMENT_LABEL = {
  cash: 'Tunai',
  qris: 'QRIS',
  transfer: 'Transfer',
};

const PAYMENT_STATUS_BADGE = {
  PENDING: 'badge--warning',
  VERIFYING: 'badge--info',
  PAID: 'badge--success',
  EXPIRED: 'badge--danger',
  FAILED: 'badge--danger',
  CANCELLED: 'badge--neutral',
};

function getStockState(product) {
  const stock = Math.max(0, Number(product.stock || 0));
  const minAlert = Number(product.minStockAlert ?? 5);
  if (stock <= 0) return 'empty';
  if (stock <= minAlert) return 'low';
  return 'ok';
}

function updateMerchantMetric(id, value) {
  const metric = document.getElementById(id);
  if (metric) metric.textContent = String(value);
}

function updateProductMetrics() {
  updateMerchantMetric('merchant-product-count', myProducts.length);
  updateMerchantMetric(
    'merchant-out-of-stock-count',
    myProducts.filter((product) => Number(product.stock) <= 0).length
  );
}

function updateOrderMetrics() {
  const activeStatuses = new Set(['pending', 'confirmed', 'processing', 'shipped']);
  updateMerchantMetric(
    'merchant-action-order-count',
    myOrders.filter((order) => activeStatuses.has(order.status)).length
  );
}

function activateHubTab(tab, moveFocus = false) {
  const tabs = Array.from(document.querySelectorAll('.hub-tab'));
  const panels = Array.from(document.querySelectorAll('.hub-panel'));
  const activePanelId = tab.getAttribute('aria-controls');

  tabs.forEach((candidate) => {
    const active = candidate === tab;
    candidate.classList.toggle('is-active', active);
    candidate.setAttribute('aria-selected', String(active));
    candidate.tabIndex = active ? 0 : -1;
  });
  panels.forEach((panel) => {
    const active = panel.id === activePanelId;
    panel.classList.toggle('is-active', active);
    panel.hidden = !active;
  });

  if (moveFocus) tab.focus();
  if (tab.dataset.tab === 'pos') renderPosProducts();
  if (tab.dataset.tab === 'hpp') calculateHpp();
  if (tab.dataset.tab === 'orders') loadOrders();
  if (tab.dataset.tab === 'payment') loadPaymentProfile();
}

document.querySelectorAll('.hub-tab').forEach((tab) => {
  tab.addEventListener('click', () => {
    activateHubTab(tab);
  });
  tab.addEventListener('keydown', (event) => {
    const tabs = Array.from(document.querySelectorAll('.hub-tab'));
    const index = tabs.indexOf(tab);
    let nextIndex;
    if (event.key === 'ArrowRight') nextIndex = (index + 1) % tabs.length;
    if (event.key === 'ArrowLeft') nextIndex = (index - 1 + tabs.length) % tabs.length;
    if (event.key === 'Home') nextIndex = 0;
    if (event.key === 'End') nextIndex = tabs.length - 1;
    if (nextIndex === undefined) return;

    event.preventDefault();
    activateHubTab(tabs[nextIndex], true);
  });
});

document.getElementById('seller-payment-form').addEventListener('submit', savePaymentProfile);

// ─── Katalog ───────────────────────────────────────────────────────
async function loadProducts() {
  updateMerchantMetric('merchant-product-count', '…');
  updateMerchantMetric('merchant-out-of-stock-count', '…');
  try {
    const user = getUser();
    const { data } = await productsApi.list({ merchantId: user.id, limit: 100 });
    myProducts = data || [];
    updateProductMetrics();
    renderTable();
    populateHppProductSelect();
    if (document.getElementById('panel-pos').classList.contains('is-active')) {
      renderPosProducts();
    }
  } catch (err) {
    updateMerchantMetric('merchant-product-count', '—');
    updateMerchantMetric('merchant-out-of-stock-count', '—');
    document.getElementById('product-table-body').innerHTML =
      `<tr><td colspan="6" class="text-center text-muted">${escapeHtml(err.message)}</td></tr>`;
  }
}

function renderLowStockAlert() {
  const banner = document.getElementById('low-stock-alert');
  const tabBadge = document.getElementById('low-stock-tab-badge');

  const emptyItems = myProducts.filter((p) => getStockState(p) === 'empty');
  const lowItems = myProducts.filter((p) => getStockState(p) === 'low');
  const alertItems = [...emptyItems, ...lowItems];

  if (tabBadge) {
    if (alertItems.length > 0) {
      tabBadge.textContent = String(alertItems.length);
      tabBadge.style.display = 'inline-flex';
    } else {
      tabBadge.style.display = 'none';
    }
  }

  if (!banner) return;
  if (!alertItems.length) {
    showLowStockOnly = false;
    banner.style.display = 'none';
    banner.innerHTML = '';
    return;
  }

  banner.style.display = 'block';
  banner.classList.toggle('stock-alert-banner--danger', emptyItems.length > 0);

  const summaryParts = [];
  if (emptyItems.length) summaryParts.push(`${emptyItems.length} produk habis`);
  if (lowItems.length) summaryParts.push(`${lowItems.length} produk stok menipis`);

  const chips = alertItems
    .slice(0, 6)
    .map((p) => {
      const state = getStockState(p);
      const minAlert = Number(p.minStockAlert ?? 5);
      const unit = escapeHtml(p.unit || 'pcs');
      const label =
        state === 'empty'
          ? `${escapeHtml(p.name)} · Habis`
          : `${escapeHtml(p.name)} · Sisa ${p.stock} ${unit} (min ${minAlert})`;
      return `<button type="button" class="stock-alert-chip ${state === 'empty' ? 'stock-alert-chip--empty' : ''}" data-restock-id="${escapeHtml(p.id)}">${label}</button>`;
    })
    .join('');
  const extraCount = alertItems.length > 6 ? `<span class="text-muted" style="font-size:0.75rem">+${alertItems.length - 6} lainnya</span>` : '';

  banner.innerHTML = `
    <div class="stock-alert-banner__header">
      <div>
        <div class="stock-alert-banner__title">Peringatan Stok Menipis (${alertItems.length} produk)</div>
        <div class="stock-alert-banner__sub">${summaryParts.join(' · ')}. Klik produk untuk tambah stok.</div>
      </div>
      <button type="button" class="btn btn--outline btn--sm" id="btn-toggle-low-stock">
        ${showLowStockOnly ? 'Tampilkan semua produk' : 'Tampilkan stok menipis saja'}
      </button>
    </div>
    <div class="stock-alert-banner__chips">
      ${chips}
      ${extraCount}
    </div>
  `;

  document.getElementById('btn-toggle-low-stock')?.addEventListener('click', () => {
    showLowStockOnly = !showLowStockOnly;
    renderTable();
  });

  banner.querySelectorAll('[data-restock-id]').forEach((btn) => {
    btn.addEventListener('click', () => openEdit(btn.dataset.restockId, { focusStock: true }));
  });
}

function renderTable() {
  renderLowStockAlert();

  const tbody = document.getElementById('product-table-body');
  if (!myProducts.length) {
    tbody.innerHTML = '<tr><td colspan="6" class="text-center text-muted">Belum ada produk. Tambah produk pertama Anda!</td></tr>';
    return;
  }

  const displayed = showLowStockOnly
    ? myProducts.filter((p) => getStockState(p) !== 'ok')
    : myProducts;

  if (!displayed.length) {
    tbody.innerHTML = '<tr><td colspan="6" class="text-center text-muted">Semua produk memiliki stok aman.</td></tr>';
    return;
  }

  tbody.innerHTML = displayed
    .map((p) => {
      const thumbUrl = resolveProductImageUrl(p.imageUrl, WEB_BASE);
      const thumbHtml = thumbUrl
        ? `<img src="${escapeHtml(thumbUrl)}" alt="${escapeHtml(p.name)}" class="product-thumb-mini" />`
        : '';
      const state = getStockState(p);
      const minAlert = Number(p.minStockAlert ?? 5);
      const unit = escapeHtml(p.unit || 'pcs');
      const rowClass =
        state === 'empty' ? 'stock-row--empty' : state === 'low' ? 'stock-row--low' : '';

      return `
    <tr class="${rowClass}">
      <td class="font-medium">
        <div class="product-name-cell">
          ${thumbHtml}
          <span>${escapeHtml(p.name)}</span>
        </div>
      </td>
      <td>${formatCurrency(p.price)}</td>
      <td>
        <div class="stock-cell">
          ${formatStockPill(p)}
          <span class="stock-cell__threshold">Batas min: ${minAlert} ${unit}</span>
        </div>
      </td>
      <td>${formatCurrency(p.hpp || 0)}</td>
      <td><span class="badge badge--neutral">${escapeHtml(p.category)}</span></td>
      <td>
        <button class="btn btn--ghost btn--sm" data-edit="${escapeHtml(p.id)}">Edit</button>
        <button class="btn btn--ghost btn--sm" data-del="${escapeHtml(p.id)}" style="color:var(--color-danger)">Hapus</button>
      </td>
    </tr>
  `;
    })
    .join('');

  tbody.querySelectorAll('[data-edit]').forEach((btn) => {
    btn.addEventListener('click', () => openEdit(btn.dataset.edit));
  });
  tbody.querySelectorAll('[data-del]').forEach((btn) => {
    btn.addEventListener('click', () => removeProduct(btn.dataset.del));
  });
}

function renderImagePreview(rawUrl) {
  const preview = document.getElementById('pf-image-preview');
  if (!preview) return;
  const resolved = resolveProductImageUrl(rawUrl, WEB_BASE);
  if (!resolved) {
    preview.innerHTML = '<span>Belum ada foto produk</span>';
    return;
  }
  preview.innerHTML = `<img src="${escapeHtml(resolved)}" alt="Pratinjau produk" />`;
  const img = preview.querySelector('img');
  img?.addEventListener('error', () => {
    preview.innerHTML = '<span>URL gambar tidak dapat dimuat</span>';
  });
}

document.getElementById('pf-image-url').addEventListener('input', (e) => {
  renderImagePreview(e.target.value);
});

document.getElementById('btn-sample-image').addEventListener('click', () => {
  const category = document.getElementById('pf-category').value;
  const samplePath = getSampleImageForCategory(category);
  const input = document.getElementById('pf-image-url');
  input.value = samplePath;
  renderImagePreview(samplePath);
});

document.getElementById('btn-clear-image').addEventListener('click', () => {
  const input = document.getElementById('pf-image-url');
  input.value = '';
  renderImagePreview('');
});

function openNewProductForm() {
  document.getElementById('product-modal-title').textContent = 'Tambah Produk';
  document.getElementById('product-id').value = '';
  document.getElementById('product-form').reset();
  document.getElementById('pf-min-stock').value = '5';
  document.getElementById('pf-unit').value = 'pcs';
  renderImagePreview('');
  openModal('product-modal');
}

document.getElementById('btn-add-product').addEventListener('click', openNewProductForm);
document.getElementById('btn-dashboard-add-product').addEventListener('click', openNewProductForm);

function openEdit(id, { focusStock = false } = {}) {
  const p = myProducts.find((x) => x.id === id);
  if (!p) return;
  document.getElementById('product-modal-title').textContent = 'Edit Produk';
  document.getElementById('product-id').value = p.id;
  document.getElementById('pf-name').value = p.name;
  document.getElementById('pf-price').value = p.price;
  document.getElementById('pf-stock').value = p.stock;
  document.getElementById('pf-unit').value = p.unit || 'pcs';
  document.getElementById('pf-min-stock').value = p.minStockAlert ?? 5;
  document.getElementById('pf-hpp').value = p.hpp || 0;
  document.getElementById('pf-category').value = p.category || 'Umum';
  document.getElementById('pf-image-url').value = p.imageUrl || '';
  document.getElementById('pf-desc').value = p.description || '';
  renderImagePreview(p.imageUrl || '');
  openModal('product-modal');
  if (focusStock) {
    const stockInput = document.getElementById('pf-stock');
    stockInput?.focus();
    stockInput?.select();
  }
}

document.getElementById('btn-save-product').addEventListener('click', async () => {
  const id = document.getElementById('product-id').value;
  const rawMinStock = document.getElementById('pf-min-stock').value.trim();
  const minStockAlert = rawMinStock === '' ? 5 : Math.max(0, Math.round(Number(rawMinStock)));
  const unit = document.getElementById('pf-unit').value.trim() || 'pcs';

  const body = {
    name: document.getElementById('pf-name').value.trim(),
    price: Number(document.getElementById('pf-price').value),
    stock: Number(document.getElementById('pf-stock').value),
    unit,
    minStockAlert,
    hpp: Number(document.getElementById('pf-hpp').value),
    category: document.getElementById('pf-category').value,
    imageUrl: document.getElementById('pf-image-url').value.trim(),
    description: document.getElementById('pf-desc').value.trim(),
  };

  try {
    if (id) {
      await productsApi.update(id, body);
      showToast('Produk diperbarui', 'success');
    } else {
      await productsApi.create(body);
      showToast('Produk ditambahkan', 'success');
    }
    closeModal('product-modal');
    loadProducts();
  } catch (err) {
    showToast(err.message || 'Gagal menyimpan', 'error');
  }
});

async function removeProduct(id) {
  if (!confirm('Hapus produk ini?')) return;
  try {
    await productsApi.remove(id);
    showToast('Produk dihapus', 'success');
    loadProducts();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

// ─── Kasir Mini ────────────────────────────────────────────────────
function renderPosProducts() {
  const el = document.getElementById('pos-products');
  const search = document.getElementById('pos-search').value.trim().toLowerCase();
  el.innerHTML = myProducts
    .filter((p) => p.stock > 0 && p.name.toLowerCase().includes(search))
    .map(
      (p) => `
    <div class="pos-product" data-pos-add="${escapeHtml(p.id)}">
      <div>
        <div class="font-medium" style="font-size:0.875rem">${escapeHtml(p.name)}</div>
        <div class="text-muted flex items-center gap-2" style="font-size:0.75rem;flex-wrap:wrap">
          <span>${formatCurrency(p.price)}</span>
          ${getStockState(p) === 'low' ? formatStockPill(p) : `<span>· stok ${p.stock}</span>`}
        </div>
      </div>
      <button type="button" class="btn btn--primary btn--sm">${icon('plus')}</button>
    </div>
  `
      )
      .join('') || '<div class="empty">Tidak ada produk berstok</div>';

  el.querySelectorAll('[data-pos-add]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const p = myProducts.find((x) => x.id === btn.dataset.posAdd);
      if (!p) return;
      const existing = posCart.find((i) => i.productId === p.id);
      if (existing) {
        if (existing.quantity < p.stock) existing.quantity++;
      } else {
        posCart.push({ productId: p.id, name: p.name, price: p.price, quantity: 1 });
      }
      renderPosCart();
    });
  });
}

function updatePaymentMethodUI(total = 0) {
  document.querySelectorAll('[data-pay]').forEach((btn) => {
    const active = btn.dataset.pay === posPaymentMethod;
    btn.classList.toggle('is-selected', active);
    btn.setAttribute('aria-pressed', String(active));
  });

  const qrisPreview = document.getElementById('pos-qris-preview');
  const qrisAmount = document.getElementById('pos-qris-amount');
  const checkoutBtn = document.getElementById('btn-pos-checkout');
  if (qrisPreview) {
    qrisPreview.style.display = posPaymentMethod === 'qris' && posCart.length ? 'flex' : 'none';
  }
  if (qrisAmount) {
    qrisAmount.textContent = formatCurrency(total);
  }
  if (checkoutBtn) {
    checkoutBtn.textContent =
      posPaymentMethod === 'qris' ? 'Buat QRIS Dynamic (5 Menit)' : 'Proses Pembayaran Tunai';
  }
}

document.querySelectorAll('[data-pay]').forEach((btn) => {
  btn.addEventListener('click', () => {
    posPaymentMethod = btn.dataset.pay || 'cash';
    const total = posCart.reduce((s, i) => s + i.price * i.quantity, 0);
    updatePaymentMethodUI(total);
  });
});

function renderPosCart() {
  const el = document.getElementById('pos-cart-items');
  const totalEl = document.getElementById('pos-total');
  const payBox = document.getElementById('pos-payment-box');
  const btn = document.getElementById('btn-pos-checkout');

  if (!posCart.length) {
    el.innerHTML = '<div class="empty" style="padding:24px">Belum ada item</div>';
    totalEl.style.display = 'none';
    document.getElementById('pos-checkout-fields').style.display = 'none';
    payBox.style.display = 'none';
    btn.style.display = 'none';
    updatePaymentMethodUI(0);
    return;
  }

  const total = posCart.reduce((s, i) => s + i.price * i.quantity, 0);
  el.innerHTML = posCart
    .map(
      (i) => `
    <div class="cart-item">
      <div class="cart-item__info">
        <div class="cart-item__name">${escapeHtml(i.name)}</div>
        <div class="cart-item__meta">${formatCurrency(i.price)} × ${i.quantity}</div>
      </div>
      <div class="cart-item__qty">
        <button type="button" class="btn btn--ghost btn--sm" data-pos-qty="${escapeHtml(i.productId)}" data-delta="-1" aria-label="Kurangi ${escapeHtml(i.name)}">${icon('minus')}</button>
        <span>${i.quantity}</span>
        <button type="button" class="btn btn--ghost btn--sm" data-pos-qty="${escapeHtml(i.productId)}" data-delta="1" aria-label="Tambah ${escapeHtml(i.name)}" ${i.quantity >= (myProducts.find((p) => p.id === i.productId)?.stock || 0) ? 'disabled' : ''}>${icon('plus')}</button>
        <button type="button" class="btn btn--ghost btn--sm" data-pos-remove="${escapeHtml(i.productId)}" aria-label="Hapus ${escapeHtml(i.name)}">Hapus</button>
      </div>
      <strong style="font-size:0.875rem">${formatCurrency(i.price * i.quantity)}</strong>
    </div>
  `
    )
    .join('');

  el.querySelectorAll('[data-pos-qty]').forEach((qtyBtn) => {
    qtyBtn.addEventListener('click', () => {
      const id = qtyBtn.dataset.posQty;
      const delta = Number(qtyBtn.dataset.delta);
      const item = posCart.find((x) => x.productId === id);
      const prod = myProducts.find((x) => x.id === id);
      if (!item) return;

      const nextQty = item.quantity + delta;
      if (nextQty <= 0) {
        posCart = posCart.filter((x) => x.productId !== id);
      } else if (!prod || nextQty <= prod.stock) {
        item.quantity = nextQty;
      } else {
        showToast(`Maksimal stok tersedia (${prod.stock})`, 'error');
      }
      renderPosCart();
    });
  });

  document.getElementById('pos-total-value').textContent = formatCurrency(total);
  totalEl.style.display = 'flex';
  document.getElementById('pos-checkout-fields').style.display = 'block';
  payBox.style.display = 'block';
  btn.style.display = 'block';

  el.querySelectorAll('[data-pos-remove]').forEach((control) => {
    control.addEventListener('click', () => {
      posCart = posCart.filter((item) => item.productId !== control.dataset.posRemove);
      renderPosCart();
    });
  });
  updatePaymentMethodUI(total);
}

document.getElementById('btn-pos-checkout').addEventListener('click', async () => {
  if (!posCart.length) return;
  const paymentMethod = posPaymentMethod === 'cash' ? 'tunai' : 'qris';
  if (
    paymentMethod === 'qris' &&
    !confirm('Pastikan pembayaran QRIS sudah diterima. Lanjutkan konfirmasi pembayaran?')
  ) {
    return;
  }

  const button = document.getElementById('btn-pos-checkout');
  button.disabled = true;
  try {
    const { data: order } = await ordersApi.createPos({
      items: posCart.map((i) => ({ productId: i.productId, quantity: i.quantity })),
      paymentMethod,
      customerName: document.getElementById('pos-customer-name').value.trim() || 'Walk-in',
      customerPhone: document.getElementById('pos-customer-phone').value.trim(),
      note: 'Kasir Mini',
    });
    posCart = [];
    renderPosCart();
    document.getElementById('pos-customer-name').value = 'Walk-in';
    document.getElementById('pos-customer-phone').value = '';
    posPaymentMethod = 'cash';
    updatePaymentMethodUI(0);
    renderReceipt(order);
    showToast('Pembayaran dicatat dan stok diperbarui.', 'success');
    await Promise.all([loadProducts(), loadOrders()]);
  } catch (err) {
    showToast(err.message || 'Gagal proses', 'error');
    if (err.status === 400 || err.status === 409) await loadProducts();
  } finally {
    button.disabled = false;
  }
});

document.getElementById('pos-search').addEventListener('input', renderPosProducts);
document.getElementById('pos-receipt').addEventListener('click', (event) => {
  if (event.target.closest('#pos-receipt-print')) window.print();
  if (event.target.closest('#pos-receipt-close')) {
    document.getElementById('pos-receipt').style.display = 'none';
  }
});

function renderReceipt(order) {
  const receipt = document.getElementById('pos-receipt');
  receipt.innerHTML = `
    <div class="pos-receipt__header">
      <div>
        <p class="page__kicker">KaryaLoka · Kasir Mini</p>
        <h2 class="font-semibold">Transaksi berhasil</h2>
        <p class="text-muted">${escapeHtml(order.id)} · ${new Date(order.paidAt).toLocaleString('id-ID')}</p>
      </div>
      <div class="pos-receipt__actions">
        <button type="button" class="btn btn--outline btn--sm" id="pos-receipt-print">Cetak struk</button>
        <button type="button" class="btn btn--ghost btn--sm" id="pos-receipt-close">Tutup</button>
      </div>
    </div>
    <p>Pelanggan: ${escapeHtml(order.customerName || 'Walk-in')}</p>
    <p>Pembayaran: ${order.paymentMethod === 'qris' ? 'QRIS (simulasi)' : 'Tunai'} · LUNAS</p>
    <div class="table-wrap mt-4">
      <table>
        <thead><tr><th>Produk</th><th>Jumlah</th><th>Subtotal</th></tr></thead>
        <tbody>
          ${order.items.map((item) => `
            <tr>
              <td>${escapeHtml(item.name)}</td>
              <td>${item.quantity}</td>
              <td>${formatCurrency(item.subtotal)}</td>
            </tr>
          `).join('')}
        </tbody>
        <tfoot><tr><th colspan="2">Total</th><th>${formatCurrency(order.total)}</th></tr></tfoot>
      </table>
    </div>
  `;
  receipt.style.display = 'block';
}

// ─── HPP Calculator ────────────────────────────────────────────────
function populateHppProductSelect() {
  const select = document.getElementById('hpp-product');
  if (!select) return;
  const previous = select.value;

  select.innerHTML =
    '<option value="">— Pilih produk —</option>' +
    myProducts
      .map(
        (p) =>
          `<option value="${escapeHtml(p.id)}">${escapeHtml(p.name)} (${formatCurrency(p.price)})</option>`
      )
      .join('');

  if (previous && myProducts.some((p) => p.id === previous)) {
    select.value = previous;
  } else if (myProducts.length) {
    select.value = myProducts[0].id;
  }
  updateHppCurrentRef();
}

function updateHppCurrentRef() {
  const select = document.getElementById('hpp-product');
  const refEl = document.getElementById('hpp-current-ref');
  if (!select || !refEl) return;

  const prod = myProducts.find((p) => p.id === select.value);
  if (!prod) {
    refEl.style.display = 'none';
    return;
  }

  refEl.style.display = 'block';
  refEl.innerHTML = `Saat ini: <strong>${escapeHtml(prod.name)}</strong> · Harga jual <strong>${formatCurrency(prod.price)}</strong> · HPP <strong>${formatCurrency(prod.hpp || 0)}</strong>`;
}

function syncMarginInputs(rawVal) {
  const clamped = Math.min(60, Math.max(15, Math.round(Number(rawVal) || 30)));
  document.getElementById('hpp-margin').value = clamped;
  document.getElementById('hpp-margin-range').value = clamped;
  document.querySelectorAll('[data-margin-preset]').forEach((btn) => {
    btn.classList.toggle('is-active', Number(btn.dataset.marginPreset) === clamped);
  });
  return clamped;
}

function calculateHpp() {
  const bahan = Math.max(0, Number(document.getElementById('hpp-bahan').value) || 0);
  const tenaga = Math.max(0, Number(document.getElementById('hpp-tenaga').value) || 0);
  const overhead = Math.max(0, Number(document.getElementById('hpp-overhead').value) || 0);
  const unit = Math.max(1, Number(document.getElementById('hpp-unit').value) || 1);
  const margin = syncMarginInputs(document.getElementById('hpp-margin').value);

  const totalCost = bahan + tenaga + overhead;
  const hpp = Math.round(totalCost / unit);
  const sell = Math.round(hpp * (1 + margin / 100));
  const profit = Math.max(0, sell - hpp);

  lastHppCalc = { hpp, sell, margin };

  document.getElementById('hpp-value').textContent = formatCurrency(hpp);
  document.getElementById('hpp-sell').textContent = formatCurrency(sell);
  document.getElementById('hpp-margin-label').textContent = String(margin);
  document.getElementById('hpp-unit-profit').textContent = formatCurrency(profit);
  document.getElementById('hpp-result').style.display = 'block';
}

document.getElementById('hpp-product').addEventListener('change', updateHppCurrentRef);
document.getElementById('btn-calc-hpp').addEventListener('click', calculateHpp);

['hpp-bahan', 'hpp-tenaga', 'hpp-overhead', 'hpp-unit'].forEach((id) => {
  document.getElementById(id).addEventListener('input', calculateHpp);
});

document.getElementById('hpp-margin').addEventListener('input', (e) => {
  syncMarginInputs(e.target.value);
  calculateHpp();
});

document.getElementById('hpp-margin-range').addEventListener('input', (e) => {
  document.getElementById('hpp-margin').value = e.target.value;
  calculateHpp();
});

document.querySelectorAll('[data-margin-preset]').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.getElementById('hpp-margin').value = btn.dataset.marginPreset;
    calculateHpp();
  });
});

document.getElementById('btn-apply-hpp').addEventListener('click', async () => {
  const productId = document.getElementById('hpp-product').value;
  if (!productId) {
    showToast('Pilih produk target terlebih dahulu', 'error');
    return;
  }

  calculateHpp();
  if (lastHppCalc.sell <= 0) {
    showToast('Harga jual hasil perhitungan harus lebih dari Rp 0', 'error');
    return;
  }

  try {
    await productsApi.update(productId, {
      hpp: lastHppCalc.hpp,
      price: lastHppCalc.sell,
    });
    showToast(
      `HPP (${formatCurrency(lastHppCalc.hpp)}) & harga jual (${formatCurrency(lastHppCalc.sell)}) diterapkan`,
      'success'
    );
    await loadProducts();
    updateHppCurrentRef();
  } catch (err) {
    showToast(err.message || 'Gagal memperbarui produk', 'error');
  }
});

// ─── Pesanan Masuk & Pembatalan ────────────────────────────────────
async function loadOrders() {
  const tbody = document.getElementById('orders-table-body');
  if (!tbody) return;

  updateMerchantMetric('merchant-action-order-count', '…');
  try {
    const { data } = await ordersApi.list();
    myOrders = data || [];
    updateOrderMetrics();
    renderOrders();
  } catch (err) {
    updateMerchantMetric('merchant-action-order-count', '—');
    tbody.innerHTML = `<tr><td colspan="7" class="text-center text-muted">${escapeHtml(err.message)}</td></tr>`;
  }
}

function getNextOrderAction(status) {
  switch (status) {
    case 'pending':
      return { status: 'confirmed', label: 'Konfirmasi' };
    case 'confirmed':
      return { status: 'processing', label: 'Proses' };
    case 'processing':
      return { status: 'completed', label: 'Selesai' };
    case 'shipped':
      return { status: 'completed', label: 'Selesai' };
    default:
      return null;
  }
}

function renderOrders() {
  const tbody = document.getElementById('orders-table-body');
  if (!tbody) return;

  if (!myOrders.length) {
    tbody.innerHTML = '<tr><td colspan="7" class="text-center text-muted">Belum ada pesanan masuk</td></tr>';
    return;
  }

  tbody.innerHTML = myOrders
    .map((o) => {
      const dateStr = new Date(o.createdAt).toLocaleDateString('id-ID');
      const customer = escapeHtml(o.customerName || 'Pembeli');
      const channelLabel = o.channel === 'pos' ? 'Kasir Mini' : 'Etalase';
      const itemsText = (o.items || [])
        .map((i) => `${escapeHtml(i.name)} ×${i.quantity}`)
        .join(', ');
      const payLabel = PAYMENT_LABEL[o.paymentMethod || 'cash'] || 'Tunai';
      const payStatus = String(o.paymentStatus || 'PAID').toUpperCase();
      const payStatusCls = PAYMENT_STATUS_BADGE[payStatus] || 'badge--neutral';
      const isQrisUnpaid =
        o.paymentMethod === 'qris' &&
        o.status !== 'cancelled' &&
        payStatus !== 'PAID' &&
        payStatus !== 'CANCELLED';
      const statusLabel = ORDER_STATUS_LABEL[o.status] || o.status;
      const badgeClass = ORDER_STATUS_BADGE[o.status] || 'badge--neutral';
      const nextAct = isQrisUnpaid ? null : getNextOrderAction(o.status);
      const txCodeHtml = o.transactionCode
        ? `<div class="text-muted" style="font-size:0.72rem">${escapeHtml(o.transactionCode)}</div>`
        : '';

      const cancelledText =
        o.stockDeducted === false ? 'Dibatalkan (belum bayar)' : 'Stok dipulihkan';

      const awaitingPayment = o.source === 'online' && o.paymentStatus === 'pending';
      const actionButtons = awaitingPayment
        ? `<button type="button" class="btn btn--primary btn--sm" data-confirm-payment="${escapeHtml(o.id)}">Konfirmasi pembayaran</button>`
        : o.status === 'cancelled' || o.status === 'expired'
          ? `<span class="text-muted" style="font-size:0.75rem">${o.status === 'expired' ? 'Pesanan berakhir' : cancelledText}</span>`
          : `
            <div class="flex gap-1" style="flex-wrap:wrap">
              ${
                isQrisUnpaid
                  ? `<button type="button" class="btn btn--secondary btn--sm" data-order-qris="${escapeHtml(o.id)}">${payStatus === 'EXPIRED' ? 'Cek / QR Baru' : 'Lihat QRIS'}</button>`
                  : ''
              }
              ${
                nextAct
                  ? `<button type="button" class="btn btn--primary btn--sm" data-order-status="${escapeHtml(o.id)}" data-next="${nextAct.status}">${nextAct.label}</button>`
                  : ''
              }
              ${
                o.source !== 'pos' && o.source !== 'online'
                  ? `<button type="button" class="btn btn--outline btn--sm" data-order-cancel="${escapeHtml(o.id)}" style="color:var(--color-danger)">Batalkan</button>`
                  : ''
              }
            </div>
          `;

      return `
        <tr>
          <td>${dateStr}${txCodeHtml}</td>
          <td>
            <div class="font-medium">${customer}</div>
            <div class="text-muted" style="font-size:0.74rem">${channelLabel}</div>
          </td>
          <td>${itemsText}</td>
          <td>
            <div class="flex gap-1" style="flex-wrap:wrap;align-items:center">
              <span class="badge badge--info">${escapeHtml(payLabel)}</span>
              <span class="badge ${o.paymentStatus === 'paid' || o.paymentStatus === 'PAID' ? 'badge--success' : o.paymentStatus === 'pending' ? 'badge--warning' : payStatusCls}">${escapeHtml(o.paymentStatus === 'pending' ? 'Menunggu pembayaran' : o.paymentStatus === 'paid' ? 'Lunas' : payStatus)}</span>
            </div>
          </td>
          <td class="font-medium">${formatCurrency(o.total)}</td>
          <td><span class="badge ${badgeClass}">${escapeHtml(statusLabel)}</span></td>
          <td>${actionButtons}</td>
        </tr>
      `;
    })
    .join('');

  tbody.querySelectorAll('[data-order-qris]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = myOrders.find((x) => x.id === btn.dataset.orderQris);
      if (!target) return;
      openQrisPaymentModal(target, {
        onPaid: async () => {
          await Promise.all([loadProducts(), loadOrders()]);
        },
        onChange: async () => {
          await Promise.all([loadProducts(), loadOrders()]);
        },
      });
    });
  });

  tbody.querySelectorAll('[data-order-status]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      try {
        await ordersApi.updateStatus(btn.dataset.orderStatus, btn.dataset.next);
        showToast('Status pesanan diperbarui', 'success');
        loadOrders();
      } catch (err) {
        showToast(err.message || 'Gagal memperbarui status', 'error');
      }
    });
  });

  tbody.querySelectorAll('[data-confirm-payment]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      if (!confirm('Pastikan dana sudah benar-benar masuk ke rekening Anda. Konfirmasi akan mengurangi stok dan mencatat cashflow.')) return;
      btn.disabled = true;
      try {
        await ordersApi.confirmPayment(btn.dataset.confirmPayment);
        showToast('Pembayaran dikonfirmasi; stok dan cashflow diperbarui.', 'success');
        await Promise.all([loadOrders(), loadProducts()]);
      } catch (err) {
        showToast(err.message || 'Gagal mengonfirmasi pembayaran', 'error');
        btn.disabled = false;
      }
    });
  });
}

async function loadPaymentProfile() {
  const form = document.getElementById('seller-payment-form');
  try {
    const { data } = await merchantsApi.paymentProfile();
    for (const [key, value] of Object.entries(data || {})) {
      const field = form.elements.namedItem(key);
      if (field) field.value = value || '';
    }
  } catch (err) {
    showToast(err.message || 'Gagal memuat detail pembayaran', 'error');
  }
}

async function savePaymentProfile(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const button = form.querySelector('[type="submit"]');
  const data = Object.fromEntries(new FormData(form).entries());
  button.disabled = true;
  try {
    await merchantsApi.updatePaymentProfile(data);
    showToast('Rekening dan kontak WhatsApp berhasil disimpan.', 'success');
  } catch (err) {
    showToast(err.message || 'Gagal menyimpan detail pembayaran', 'error');
  } finally {
    button.disabled = false;
  }
}

document.getElementById('btn-refresh-orders').addEventListener('click', loadOrders);

await loadProducts();
calculateHpp();
loadOrders();
loadPaymentProfile();
