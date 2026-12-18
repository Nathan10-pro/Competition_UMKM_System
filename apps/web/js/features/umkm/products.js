import { renderNavbar } from '../../components/navbar.js';
import { productsApi, ordersApi, merchantsApi } from '../../lib/api.js';
import { requireAuth, formatCurrency, getUser, syncCurrentUserProfile } from '../../lib/auth.js';
import { showToast, openModal, closeModal, setupModalClose } from '../../components/ui.js';
import { icon } from '../../components/icons.js';
import { getSampleImageForCategory, resolveProductImageUrl } from '../../lib/sample-images.js';
import { escapeHtml, formatStockPill } from '../../lib/stock-ui.js';
import { openQrisPaymentModal } from '../../components/qris-modal.js';

if (!requireAuth(['merchant'])) throw new Error('auth required');

const WEB_BASE = new URL('../../../', import.meta.url);

renderNavbar('umkm');
syncCurrentUserProfile().then(() => renderNavbar('umkm'));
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
let catalogViewMode = 'cards';
let pendingImageFile = null; // { filename, mimeType, dataBase64 }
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
  debt: 'Hutang',
  transfer: 'Transfer',
};

const PAYMENT_STATUS_BADGE = {
  PENDING: 'badge--warning',
  VERIFYING: 'badge--info',
  PAID: 'badge--success',
  UNPAID: 'badge--danger',
  EXPIRED: 'badge--danger',
  FAILED: 'badge--danger',
  CANCELLED: 'badge--neutral',
};

const PAYMENT_STATUS_LABEL = {
  PENDING: 'Menunggu QRIS',
  VERIFYING: 'Diverifikasi',
  PAID: 'Lunas',
  UNPAID: 'Hutang Belum Lunas',
  EXPIRED: 'Kedaluwarsa',
  FAILED: 'Gagal',
  CANCELLED: 'Dibatalkan',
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
  if (!tab) return;
  const tabs = Array.from(document.querySelectorAll('.hub-tab'));
  const panels = Array.from(document.querySelectorAll('.hub-panel'));
  const activePanelId = tab.getAttribute('aria-controls') || `panel-${tab.dataset.tab}`;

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

function switchTab(tabName) {
  const tab = document.querySelector(`.hub-tab[data-tab="${tabName}"]`);
  if (tab) activateHubTab(tab);
}

document.querySelectorAll('.hub-tab').forEach((tab) => {
  tab.addEventListener('click', () => activateHubTab(tab));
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

// View Mode toggle (Kartu / Tabel)
document.querySelectorAll('[data-view-mode]').forEach((btn) => {
  btn.addEventListener('click', () => {
    catalogViewMode = btn.dataset.viewMode;
    document.querySelectorAll('[data-view-mode]').forEach((b) => {
      b.classList.toggle('is-active', b.dataset.viewMode === catalogViewMode);
    });
    document.getElementById('product-card-grid').style.display = catalogViewMode === 'cards' ? 'grid' : 'none';
    document.getElementById('product-table-wrap').style.display = catalogViewMode === 'table' ? 'block' : 'none';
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
    renderCatalog();
    populateHppProductSelect();
    if (document.getElementById('panel-pos').classList.contains('is-active')) {
      renderPosProducts();
    }
    const qProduct = new URLSearchParams(window.location.search).get('product');
    if (qProduct && !window.__openedQueryProduct) {
      window.__openedQueryProduct = true;
      const found = myProducts.find((p) => p.id === qProduct);
      if (found) openProductDetailModal(found);
    }
  } catch (err) {
    updateMerchantMetric('merchant-product-count', '—');
    updateMerchantMetric('merchant-out-of-stock-count', '—');
    document.getElementById('product-card-grid').innerHTML =
      `<div class="empty">${escapeHtml(err.message)}</div>`;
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

  const names = alertItems
    .slice(0, 3)
    .map((p) => `${escapeHtml(p.name)} (${p.stock} ${escapeHtml(p.unit || 'pcs')})`)
    .join(', ');
  const more = alertItems.length > 3 ? ` dan ${alertItems.length - 3} produk lainnya` : '';

  banner.style.display = 'flex';
  banner.className = `stock-alert-banner ${emptyItems.length ? 'stock-alert-banner--danger' : 'stock-alert-banner--warning'}`;
  banner.innerHTML = `
    <div class="stock-alert-banner__text">
      <strong>Perhatian Stok (${alertItems.length} produk):</strong>
      ${emptyItems.length ? `${emptyItems.length} habis` : ''}${emptyItems.length && lowItems.length ? ' · ' : ''}${lowItems.length ? `${lowItems.length} menipis` : ''}: ${names}${more}.
    </div>
    <button type="button" class="btn btn--outline btn--sm" id="btn-toggle-low-stock">
      ${showLowStockOnly ? 'Tampilkan Semua' : 'Lihat yang Perlu Restock'}
    </button>
  `;

  document.getElementById('btn-toggle-low-stock')?.addEventListener('click', () => {
    showLowStockOnly = !showLowStockOnly;
    renderCatalog();
  });
}

function getFilteredProducts() {
  const q = (document.getElementById('cat-search')?.value || '').trim().toLowerCase();
  const cat = document.getElementById('cat-filter')?.value || '';
  const stockFilter = document.getElementById('cat-stock-filter')?.value || '';
  const sort = document.getElementById('cat-sort')?.value || 'name-asc';

  let list = myProducts.filter((p) => {
    if (showLowStockOnly && getStockState(p) === 'ok') return false;
    if (q && !`${p.name} ${p.description || ''} ${p.category || ''}`.toLowerCase().includes(q)) return false;
    if (cat && p.category !== cat) return false;
    if (stockFilter && getStockState(p) !== stockFilter) return false;
    return true;
  });

  list = [...list].sort((a, b) => {
    if (sort === 'price-asc') return Number(a.price || 0) - Number(b.price || 0);
    if (sort === 'price-desc') return Number(b.price || 0) - Number(a.price || 0);
    if (sort === 'stock-asc') return Number(a.stock || 0) - Number(b.stock || 0);
    return String(a.name || '').localeCompare(String(b.name || ''), 'id');
  });

  return list;
}

function renderCatalog() {
  renderLowStockAlert();
  const list = getFilteredProducts();
  renderCards(list);
  renderTable(list);
}

function renderCards(list) {
  const grid = document.getElementById('product-card-grid');
  if (!grid) return;

  if (!list.length) {
    grid.innerHTML = `<div class="empty" style="grid-column:1/-1;padding:36px">${
      myProducts.length ? 'Tidak ada produk yang cocok dengan filter.' : 'Belum ada produk. Klik "+ Tambah Produk" untuk memulai.'
    }</div>`;
    return;
  }

  grid.innerHTML = list
    .map((p) => {
      const state = getStockState(p);
      const fallbackUrl = new URL(getSampleImageForCategory(p.category).replace(/^\/+/, ''), WEB_BASE).href;
      const imgUrl = resolveProductImageUrl(p.imageUrl, WEB_BASE) || fallbackUrl;
      return `
        <article class="catalog-card ${state === 'empty' ? 'is-out' : ''}" data-card-product="${escapeHtml(p.id)}">
          <button type="button" class="catalog-card__more" data-more-product="${escapeHtml(p.id)}" aria-label="Menu aksi ${escapeHtml(p.name)}">
            ${icon('moreVertical')}
          </button>
          <button type="button" class="catalog-card__trigger" data-card-trigger="${escapeHtml(p.id)}">
            <div class="catalog-card__media">
              <img src="${escapeHtml(imgUrl)}" data-fallback="${escapeHtml(fallbackUrl)}" alt="${escapeHtml(p.name)}" width="400" height="300" loading="lazy" />
            </div>
            <div class="catalog-card__body">
              <span class="catalog-card__cat">${escapeHtml(p.category || 'Umum')}</span>
              <h3 class="catalog-card__title">${escapeHtml(p.name)}</h3>
              <p class="catalog-card__desc">${escapeHtml(p.description || 'Belum ada deskripsi produk')}</p>
              <div class="catalog-card__foot">
                <span class="catalog-card__price">${formatCurrency(p.price)}</span>
                ${formatStockPill(p)}
              </div>
            </div>
          </button>
        </article>
      `;
    })
    .join('');

  grid.querySelectorAll('img[data-fallback]').forEach((img) => {
    img.addEventListener('error', () => {
      if (img.dataset.fallback && img.src !== img.dataset.fallback) {
        img.src = img.dataset.fallback;
      }
    });
  });

  grid.querySelectorAll('[data-card-trigger]').forEach((trigger) => {
    trigger.addEventListener('click', () => {
      const prod = myProducts.find((p) => p.id === trigger.dataset.cardTrigger);
      if (prod) openPosQuickModal(prod);
    });
  });

  grid.querySelectorAll('[data-card-product]').forEach((card) => {
    const id = card.dataset.cardProduct;
    card.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      openProductContextMenu(id, e.clientX, e.clientY);
    });
  });

  grid.querySelectorAll('[data-more-product]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const rect = btn.getBoundingClientRect();
      openProductContextMenu(btn.dataset.moreProduct, rect.left - 140, rect.bottom + 6);
    });
  });
}

function renderTable(list) {
  const tbody = document.getElementById('product-table-body');
  if (!tbody) return;

  if (!list.length) {
    tbody.innerHTML = `<tr><td colspan="6" class="text-center text-muted" style="padding:24px">${
      myProducts.length ? 'Tidak ada produk yang cocok dengan filter.' : 'Belum ada produk. Tambah produk pertama Anda!'
    }</td></tr>`;
    return;
  }

  tbody.innerHTML = list
    .map((p) => {
      const state = getStockState(p);
      return `
      <tr class="${state === 'empty' ? 'row-stock-empty' : state === 'low' ? 'row-stock-low' : ''}" data-row-product="${escapeHtml(p.id)}" style="cursor:pointer">
        <td>
          <strong>${escapeHtml(p.name)}</strong>
          ${p.description ? `<div class="text-muted" style="font-size:0.78rem">${escapeHtml(p.description.slice(0, 60))}</div>` : ''}
        </td>
        <td>${formatCurrency(p.price)}</td>
        <td>
          <div class="stock-cell">
            ${formatStockPill(p)}
            <div class="stock-adjust-group">
              <button type="button" class="btn btn--ghost btn--sm" data-stock="${escapeHtml(p.id)}" data-delta="-1" aria-label="Kurangi stok" ${Number(p.stock || 0) <= 0 ? 'disabled' : ''}>−</button>
              <button type="button" class="btn btn--ghost btn--sm" data-stock="${escapeHtml(p.id)}" data-delta="5" aria-label="Tambah stok 5">+5</button>
            </div>
          </div>
        </td>
        <td>${formatCurrency(p.hpp || 0)}</td>
        <td><span class="badge badge--neutral">${escapeHtml(p.category)}</span></td>
        <td>
          <button type="button" class="btn btn--outline btn--sm" data-more-product="${escapeHtml(p.id)}" aria-label="Opsi produk">Opsi</button>
        </td>
      </tr>
    `;
    })
    .join('');

  tbody.querySelectorAll('[data-row-product]').forEach((row) => {
    const id = row.dataset.rowProduct;
    row.addEventListener('click', (e) => {
      if (e.target.closest('button')) return;
      const prod = myProducts.find((p) => p.id === id);
      if (prod) openPosQuickModal(prod);
    });
    row.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      openProductContextMenu(id, e.clientX, e.clientY);
    });
  });

  tbody.querySelectorAll('[data-stock]').forEach((btn) => {
    btn.addEventListener('click', async (e) => {
      e.stopPropagation();
      try {
        await productsApi.adjustStock(btn.dataset.stock, Number(btn.dataset.delta));
        showToast('Stok diperbarui', 'success');
        loadProducts();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });

  tbody.querySelectorAll('[data-more-product]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const rect = btn.getBoundingClientRect();
      openProductContextMenu(btn.dataset.moreProduct, rect.left - 120, rect.bottom + 4);
    });
  });
}

// ─── Context Menu Produk ───────────────────────────────────────────
const contextMenuEl = document.getElementById('product-context-menu');
let lastContextTriggerEl = null;

function closeProductContextMenu(restoreFocus = false) {
  if (contextMenuEl) {
    contextMenuEl.hidden = true;
    contextMenuEl.innerHTML = '';
  }
  if (restoreFocus && lastContextTriggerEl && document.contains(lastContextTriggerEl)) {
    lastContextTriggerEl.focus();
  }
  lastContextTriggerEl = null;
}

function openProductContextMenu(productId, clientX, clientY) {
  const prod = myProducts.find((p) => p.id === productId);
  if (!prod || !contextMenuEl) return;

  if (document.activeElement instanceof HTMLElement) {
    lastContextTriggerEl = document.activeElement;
  }

  const isOut = Number(prod.stock || 0) <= 0;

  contextMenuEl.innerHTML = `
    <button type="button" class="context-menu__item" role="menuitem" data-ctx="detail">Lihat Detail</button>
    <button type="button" class="context-menu__item" role="menuitem" data-ctx="edit">Edit Produk</button>
    <button type="button" class="context-menu__item" role="menuitem" data-ctx="restock">Ubah Stok</button>
    ${
      isOut
        ? '<button type="button" class="context-menu__item" role="menuitem" data-ctx="activate">Aktifkan Kembali</button>'
        : '<button type="button" class="context-menu__item" role="menuitem" data-ctx="mark-empty">Tandai Habis</button>'
    }
    <div class="context-menu__sep" role="separator"></div>
    <button type="button" class="context-menu__item context-menu__item--danger" role="menuitem" data-ctx="delete">Hapus Produk</button>
  `;

  contextMenuEl.hidden = false;
  const maxX = window.innerWidth - 210;
  const maxY = window.innerHeight - 230;
  contextMenuEl.style.left = `${Math.max(12, Math.min(clientX, maxX))}px`;
  contextMenuEl.style.top = `${Math.max(12, Math.min(clientY, maxY))}px`;

  const menuItems = Array.from(contextMenuEl.querySelectorAll('[role="menuitem"]'));
  requestAnimationFrame(() => menuItems[0]?.focus());

  contextMenuEl.onkeydown = (e) => {
    const idx = menuItems.indexOf(document.activeElement);
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      menuItems[(idx + 1) % menuItems.length]?.focus();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      menuItems[(idx - 1 + menuItems.length) % menuItems.length]?.focus();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      closeProductContextMenu(true);
    }
  };

  contextMenuEl.querySelectorAll('[data-ctx]').forEach((item) => {
    item.addEventListener('click', async () => {
      const action = item.dataset.ctx;
      closeProductContextMenu();

      if (action === 'detail') {
        openProductDetailModal(prod);
      } else if (action === 'edit') {
        openEditProductModal(prod);
      } else if (action === 'restock' || action === 'activate') {
        const input = window.prompt(
          action === 'activate'
            ? `Masukkan jumlah stok baru untuk mengaktifkan "${prod.name}":`
            : `Masukkan jumlah stok baru untuk "${prod.name}" (saat ini: ${prod.stock}):`,
          action === 'activate' ? '10' : String(prod.stock)
        );
        if (input === null) return;
        const nextStock = Number(input);
        if (!Number.isInteger(nextStock) || nextStock < 0) {
          showToast('Jumlah stok harus bilangan bulat >= 0', 'error');
          return;
        }
        try {
          await productsApi.update(prod.id, { stock: nextStock });
          showToast('Stok produk berhasil diperbarui', 'success');
          loadProducts();
        } catch (err) {
          showToast(err.message, 'error');
        }
      } else if (action === 'mark-empty') {
        try {
          await productsApi.update(prod.id, { stock: 0 });
          showToast(`${prod.name} ditandai habis`, 'success');
          loadProducts();
        } catch (err) {
          showToast(err.message, 'error');
        }
      } else if (action === 'delete') {
        if (!window.confirm(`Hapus produk "${prod.name}"? Riwayat transaksi lama tetap aman.`)) return;
        try {
          await productsApi.remove(prod.id);
          showToast('Produk berhasil dihapus', 'success');
          loadProducts();
        } catch (err) {
          showToast(err.message, 'error');
        }
      }
    });
  });
}

document.addEventListener('click', (e) => {
  if (contextMenuEl && !contextMenuEl.hidden && !e.target.closest('#product-context-menu')) {
    closeProductContextMenu();
  }
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && contextMenuEl && !contextMenuEl.hidden) {
    closeProductContextMenu(true);
  }
});

// ─── Detail Produk Modal ───────────────────────────────────────────
function openProductDetailModal(prod) {
  const body = document.getElementById('product-detail-body');
  const fallbackUrl = new URL(getSampleImageForCategory(prod.category).replace(/^\/+/, ''), WEB_BASE).href;
  const imgUrl = resolveProductImageUrl(prod.imageUrl, WEB_BASE) || fallbackUrl;

  body.innerHTML = `
    <div style="display:grid;gap:14px">
      <img src="${escapeHtml(imgUrl)}" data-fallback="${escapeHtml(fallbackUrl)}" alt="${escapeHtml(prod.name)}" width="440" height="220" style="width:100%;max-height:220px;object-fit:cover;border-radius:12px;border:1px solid var(--edge)" />
      <div>
        <span class="badge badge--neutral">${escapeHtml(prod.category || 'Umum')}</span>
        <h4 style="margin:8px 0 4px;font-family:var(--font-display);font-size:1.2rem">${escapeHtml(prod.name)}</h4>
        <p class="text-muted" style="margin:0;font-size:0.9rem">${escapeHtml(prod.description || 'Belum ada deskripsi.')}</p>
      </div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;padding:12px;background:var(--bg);border-radius:10px;border:1px solid var(--edge)">
        <div><small class="text-muted">Harga Jual</small><strong style="display:block;color:var(--forest)">${formatCurrency(prod.price)}</strong></div>
        <div><small class="text-muted">HPP</small><strong style="display:block">${formatCurrency(prod.hpp || 0)}</strong></div>
        <div><small class="text-muted">Stok Tersedia</small><div>${formatStockPill(prod)}</div></div>
        <div><small class="text-muted">Batas Minimum</small><strong style="display:block">${prod.minStockAlert ?? 5} ${escapeHtml(prod.unit || 'pcs')}</strong></div>
      </div>
      <div style="display:flex;justify-content:flex-end;gap:8px">
        <button type="button" class="btn btn--outline btn--sm" id="btn-detail-edit">Edit Produk</button>
        <button type="button" class="btn btn--primary btn--sm" id="btn-detail-pos" ${Number(prod.stock || 0) <= 0 ? 'disabled' : ''}>Pilih untuk Transaksi</button>
      </div>
    </div>
  `;

  body.querySelector('img')?.addEventListener('error', (e) => {
    if (e.target.dataset.fallback && e.target.src !== e.target.dataset.fallback) {
      e.target.src = e.target.dataset.fallback;
    }
  });

  document.getElementById('btn-detail-edit')?.addEventListener('click', () => {
    closeModal('product-detail-modal');
    openEditProductModal(prod);
  });
  document.getElementById('btn-detail-pos')?.addEventListener('click', () => {
    closeModal('product-detail-modal');
    openPosQuickModal(prod);
  });

  openModal('product-detail-modal');
}

// ─── Klik Kiri Produk: Modal Transaksi Cepat ──────────────────────
function openPosQuickModal(prod) {
  const stock = Math.max(0, Number(prod.stock || 0));
  const body = document.getElementById('pos-quick-body');
  const fallbackUrl = new URL(getSampleImageForCategory(prod.category).replace(/^\/+/, ''), WEB_BASE).href;
  const imgUrl = resolveProductImageUrl(prod.imageUrl, WEB_BASE) || fallbackUrl;

  if (stock <= 0) {
    body.innerHTML = `
      <div style="display:grid;gap:12px;text-align:center;padding:12px 0">
        <strong style="color:var(--primary)">Produk Sedang Habis</strong>
        <p class="text-muted" style="margin:0;font-size:0.9rem">Stok <strong>${escapeHtml(prod.name)}</strong> sedang 0. Tambahkan stok terlebih dahulu sebelum melakukan transaksi.</p>
        <div style="display:flex;justify-content:center;gap:8px">
          <button type="button" class="btn btn--outline btn--sm" data-close-modal="pos-quick-modal">Tutup</button>
          <button type="button" class="btn btn--primary btn--sm" id="btn-quick-restock">Tambah Stok Sekarang</button>
        </div>
      </div>
    `;
    body.querySelector('[data-close-modal]')?.addEventListener('click', () => closeModal('pos-quick-modal'));
    document.getElementById('btn-quick-restock')?.addEventListener('click', async () => {
      const val = window.prompt(`Masukkan jumlah stok tambahan untuk "${prod.name}":`, '10');
      if (val === null) return;
      const delta = Number(val);
      if (!Number.isInteger(delta) || delta <= 0) {
        showToast('Jumlah stok harus bilangan bulat positif', 'error');
        return;
      }
      try {
        await productsApi.adjustStock(prod.id, delta);
        showToast('Stok berhasil ditambahkan', 'success');
        closeModal('pos-quick-modal');
        loadProducts();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
    openModal('pos-quick-modal');
    return;
  }

  let qty = 1;
  body.innerHTML = `
    <div style="display:grid;gap:14px">
      <div style="display:flex;gap:12px;align-items:center">
        <img src="${escapeHtml(imgUrl)}" data-fallback="${escapeHtml(fallbackUrl)}" alt="${escapeHtml(prod.name)}" width="72" height="72" style="width:72px;height:72px;object-fit:cover;border-radius:10px;border:1px solid var(--edge);flex-shrink:0" />
        <div>
          <h4 style="margin:0 0 4px;font-size:1rem">${escapeHtml(prod.name)}</h4>
          <div style="color:var(--forest);font-weight:700">${formatCurrency(prod.price)} <span style="font-weight:400;color:var(--muted)">/ ${escapeHtml(prod.unit || 'pcs')}</span></div>
          <small class="text-muted">Stok tersedia: ${stock} ${escapeHtml(prod.unit || 'pcs')}</small>
        </div>
      </div>

      <div style="display:flex;align-items:center;justify-content:space-between;padding:12px;background:var(--bg);border-radius:10px;border:1px solid var(--edge)">
        <span style="font-weight:600">Kuantitas</span>
        <div style="display:flex;align-items:center;gap:10px">
          <button type="button" class="btn btn--outline btn--sm" id="pq-minus" aria-label="Kurangi">−</button>
          <strong id="pq-qty" style="min-width:24px;text-align:center">1</strong>
          <button type="button" class="btn btn--outline btn--sm" id="pq-plus" aria-label="Tambah">+</button>
        </div>
      </div>

      <div style="display:flex;justify-content:space-between;font-size:1rem">
        <span>Subtotal</span>
        <strong id="pq-subtotal" style="color:var(--forest)">${formatCurrency(prod.price)}</strong>
      </div>

      <div style="display:flex;gap:8px;justify-content:flex-end">
        <button type="button" class="btn btn--outline" id="pq-add-only">Tambah ke Keranjang</button>
        <button type="button" class="btn btn--primary" id="pq-go-pos">Lanjut ke Pembayaran</button>
      </div>
    </div>
  `;

  const updateQtyUi = () => {
    document.getElementById('pq-qty').textContent = String(qty);
    document.getElementById('pq-subtotal').textContent = formatCurrency(Number(prod.price || 0) * qty);
  };

  document.getElementById('pq-minus').addEventListener('click', () => {
    if (qty > 1) {
      qty -= 1;
      updateQtyUi();
    }
  });
  document.getElementById('pq-plus').addEventListener('click', () => {
    if (qty < stock) {
      qty += 1;
      updateQtyUi();
    } else {
      showToast(`Maksimal stok tersedia (${stock})`, 'error');
    }
  });

  const addQtyToCart = () => {
    const existing = posCart.find((i) => i.productId === prod.id);
    const nextQty = (existing ? existing.quantity : 0) + qty;
    if (nextQty > stock) {
      showToast(`Total di keranjang melebihi stok tersedia (${stock})`, 'error');
      return false;
    }
    if (existing) {
      existing.quantity = nextQty;
    } else {
      posCart.push({ productId: prod.id, name: prod.name, price: prod.price, quantity: qty });
    }
    renderPosCart();
    return true;
  };

  document.getElementById('pq-add-only').addEventListener('click', () => {
    if (addQtyToCart()) {
      showToast(`${prod.name} (×${qty}) masuk ke keranjang Kasir Mini`, 'success');
      closeModal('pos-quick-modal');
    }
  });

  document.getElementById('pq-go-pos').addEventListener('click', () => {
    if (addQtyToCart()) {
      closeModal('pos-quick-modal');
      switchTab('pos');
    }
  });

  openModal('pos-quick-modal');
}

// ─── Image Preview & File Picker ───────────────────────────────────
function updateImagePreview(urlOverride = null) {
  const preview = document.getElementById('pf-image-preview');
  const urlInput = document.getElementById('pf-image-url');
  if (!preview || !urlInput) return;

  const raw = urlOverride || urlInput.value.trim();
  if (!raw) {
    preview.innerHTML = '<span>Belum ada foto produk</span>';
    return;
  }

  const resolved = raw.startsWith('data:') ? raw : resolveProductImageUrl(raw, WEB_BASE);
  preview.innerHTML = `<img src="${escapeHtml(resolved)}" alt="Pratinjau foto produk" />`;
  const img = preview.querySelector('img');
  img?.addEventListener('error', () => {
    preview.innerHTML = '<span style="color:var(--color-danger)">Gambar gagal dimuat</span>';
  });
}

document.getElementById('pf-image-file')?.addEventListener('change', (e) => {
  const fileErr = document.getElementById('pf-image-file-error');
  fileErr.style.display = 'none';
  pendingImageFile = null;

  const file = e.target.files?.[0];
  if (!file) {
    updateImagePreview();
    return;
  }

  const allowed = ['image/png', 'image/jpeg', 'image/webp'];
  if (!allowed.includes(file.type)) {
    fileErr.textContent = 'Format gambar harus PNG, JPG, atau WEBP.';
    fileErr.style.display = 'block';
    e.target.value = '';
    return;
  }
  if (file.size > 2 * 1024 * 1024) {
    fileErr.textContent = 'Ukuran gambar maksimal 2 MB.';
    fileErr.style.display = 'block';
    e.target.value = '';
    return;
  }

  const reader = new FileReader();
  reader.onload = () => {
    const dataUrl = String(reader.result || '');
    pendingImageFile = {
      filename: file.name,
      mimeType: file.type,
      dataBase64: dataUrl,
    };
    updateImagePreview(dataUrl);
  };
  reader.readAsDataURL(file);
});

document.getElementById('pf-image-url').addEventListener('input', () => {
  pendingImageFile = null;
  updateImagePreview();
});
document.getElementById('btn-sample-image').addEventListener('click', () => {
  pendingImageFile = null;
  const fileEl = document.getElementById('pf-image-file');
  if (fileEl) fileEl.value = '';
  const cat = document.getElementById('pf-category').value;
  document.getElementById('pf-image-url').value = getSampleImageForCategory(cat);
  updateImagePreview();
});
document.getElementById('btn-clear-image').addEventListener('click', () => {
  pendingImageFile = null;
  const fileEl = document.getElementById('pf-image-file');
  if (fileEl) fileEl.value = '';
  document.getElementById('pf-image-url').value = '';
  updateImagePreview();
});

function openNewProductForm() {
  document.getElementById('product-form').reset();
  document.getElementById('product-id').value = '';
  document.getElementById('pf-unit').value = 'pcs';
  document.getElementById('pf-min-stock').value = '5';
  document.getElementById('pf-image-url').value = '';
  document.getElementById('pf-image-file-error').style.display = 'none';
  pendingImageFile = null;
  document.getElementById('product-modal-title').textContent = 'Tambah Produk';
  document.getElementById('btn-save-product').textContent = 'Tambah Produk';
  updateImagePreview();
  openModal('product-modal');
}

document.getElementById('btn-add-product').addEventListener('click', openNewProductForm);
document.getElementById('btn-dashboard-add-product').addEventListener('click', openNewProductForm);

function openEditProductModal(p) {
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
  document.getElementById('pf-image-file-error').style.display = 'none';
  pendingImageFile = null;
  document.getElementById('product-modal-title').textContent = 'Edit Produk';
  document.getElementById('btn-save-product').textContent = 'Simpan Perubahan';
  updateImagePreview();
  openModal('product-modal');
}

document.getElementById('btn-save-product').addEventListener('click', async () => {
  const id = document.getElementById('product-id').value;
  const saveBtn = document.getElementById('btn-save-product');
  const origLabel = saveBtn.textContent;

  const name = document.getElementById('pf-name').value.trim();
  const price = Number(document.getElementById('pf-price').value);
  const stock = Number(document.getElementById('pf-stock').value || 0);
  const hpp = Number(document.getElementById('pf-hpp').value || 0);
  const minStockAlert = Number(document.getElementById('pf-min-stock').value || 5);

  if (name.length < 2) {
    showToast('Nama produk minimal 2 karakter', 'error');
    return;
  }
  if (!Number.isFinite(price) || price <= 0) {
    showToast('Harga jual harus lebih dari Rp 0', 'error');
    return;
  }
  if (stock < 0 || hpp < 0 || minStockAlert < 0) {
    showToast('Stok, HPP, dan batas minimum tidak boleh negatif', 'error');
    return;
  }

  saveBtn.disabled = true;
  saveBtn.textContent = 'Menyimpan…';

  try {
    let imageUrl = document.getElementById('pf-image-url').value.trim();
    if (pendingImageFile) {
      const uploadRes = await productsApi.uploadImage(pendingImageFile);
      imageUrl = uploadRes.data.imageUrl;
    }

    const body = {
      name,
      price,
      stock,
      unit: document.getElementById('pf-unit').value.trim() || 'pcs',
      minStockAlert,
      hpp,
      category: document.getElementById('pf-category').value,
      imageUrl,
      description: document.getElementById('pf-desc').value.trim(),
    };

    if (id) {
      await productsApi.update(id, body);
      showToast('Produk berhasil diperbarui', 'success');
    } else {
      await productsApi.create(body);
      showToast('Produk berhasil ditambahkan', 'success');
    }
    closeModal('product-modal');
    pendingImageFile = null;
    loadProducts();
  } catch (err) {
    showToast(err.message || 'Gagal menyimpan produk', 'error');
  } finally {
    saveBtn.disabled = false;
    saveBtn.textContent = origLabel;
  }
});

// Filter listeners
['cat-search', 'cat-filter', 'cat-stock-filter', 'cat-sort'].forEach((id) => {
  const el = document.getElementById(id);
  el?.addEventListener(id === 'cat-search' ? 'input' : 'change', renderCatalog);
});

// ─── Kasir Mini (POS) ──────────────────────────────────────────────
function updatePaymentMethodUI(total = 0) {
  document.querySelectorAll('[data-pay]').forEach((btn) => {
    const active = btn.dataset.pay === posPaymentMethod;
    btn.classList.toggle('is-selected', active);
    btn.setAttribute('aria-pressed', String(active));
  });

  const qrisPreview = document.getElementById('pos-qris-preview');
  const debtPreview = document.getElementById('pos-debt-preview');
  const custReq = document.getElementById('pos-cust-req');
  const phoneReq = document.getElementById('pos-phone-req');
  const qrisAmount = document.getElementById('pos-qris-amount');
  const checkoutBtn = document.getElementById('btn-pos-checkout');

  if (qrisAmount) qrisAmount.textContent = formatCurrency(total);
  if (qrisPreview) qrisPreview.style.display = posPaymentMethod === 'qris' && total > 0 ? 'block' : 'none';
  if (debtPreview) debtPreview.style.display = posPaymentMethod === 'debt' && total > 0 ? 'block' : 'none';
  if (custReq) custReq.style.display = posPaymentMethod === 'debt' ? 'inline' : 'none';
  if (phoneReq) phoneReq.style.display = posPaymentMethod === 'debt' ? 'inline' : 'none';

  if (checkoutBtn) {
    if (posPaymentMethod === 'qris') checkoutBtn.textContent = 'Buat QRIS Dynamic';
    else if (posPaymentMethod === 'debt') checkoutBtn.textContent = 'Catat sebagai Hutang';
    else checkoutBtn.textContent = 'Konfirmasi Pembayaran Tunai';
  }
}

document.querySelectorAll('[data-pay]').forEach((btn) => {
  btn.addEventListener('click', () => {
    posPaymentMethod = btn.dataset.pay;
    const total = posCart.reduce((s, i) => s + i.price * i.quantity, 0);
    updatePaymentMethodUI(total);
  });
});

function renderPosProducts() {
  const el = document.getElementById('pos-products');
  if (!el) return;
  if (!myProducts.length) {
    el.innerHTML = '<div class="empty">Tambahkan produk terlebih dahulu</div>';
    return;
  }

  el.innerHTML = myProducts
    .map((p) => {
      const state = getStockState(p);
      const isOut = state === 'empty';
      return `
    <div class="card flex justify-between items-center ${isOut ? 'pos-product-out' : ''}" style="padding:12px 16px">
      <div>
        <strong>${escapeHtml(p.name)}</strong>
        <div style="display:flex;align-items:center;gap:8px;margin-top:4px">
          <span class="text-muted" style="font-size:0.85rem">${formatCurrency(p.price)}</span>
          ${formatStockPill(p)}
        </div>
      </div>
      <button type="button" class="btn btn--outline btn--sm" data-pos-add="${escapeHtml(p.id)}" ${isOut ? 'disabled' : ''}>
        ${isOut ? 'Habis' : '+ Tambah'}
      </button>
    </div>
  `;
    })
    .join('');

  el.querySelectorAll('[data-pos-add]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const prod = myProducts.find((p) => p.id === btn.dataset.posAdd);
      if (!prod || prod.stock <= 0) return;

      const existing = posCart.find((i) => i.productId === prod.id);
      if (existing) {
        if (existing.quantity >= prod.stock) {
          showToast(`Stok tidak cukup (tersedia: ${prod.stock})`, 'error');
          return;
        }
        existing.quantity += 1;
      } else {
        posCart.push({ productId: prod.id, name: prod.name, price: prod.price, quantity: 1 });
      }
      renderPosCart();
    });
  });
}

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
  const customerName = document.getElementById('pos-customer-name')?.value.trim() || '';
  const customerPhone = document.getElementById('pos-customer-phone')?.value.trim() || '';
  const note = document.getElementById('pos-customer-note')?.value.trim() || 'Kasir Mini';

  if (posPaymentMethod === 'debt') {
    if (customerName.length < 2) {
      showToast('Nama pelanggan wajib diisi untuk transaksi hutang', 'error');
      document.getElementById('pos-customer-name')?.focus();
      return;
    }
    if (customerPhone.replace(/\D/g, '').length < 8) {
      showToast('Nomor telepon/WhatsApp yang valid wajib diisi untuk transaksi hutang', 'error');
      document.getElementById('pos-customer-phone')?.focus();
      return;
    }
  }

  const button = document.getElementById('btn-pos-checkout');
  button.disabled = true;
  try {
    const { data: createdOrder } = await ordersApi.create({
      items: posCart.map((i) => ({ productId: i.productId, quantity: i.quantity })),
      note,
      ...(customerName ? { customerName } : { customerName: 'Pelanggan Umum' }),
      ...(customerPhone ? { customerPhone } : {}),
      paymentMethod: posPaymentMethod,
      channel: 'pos',
    });
    posCart = [];
    document.getElementById('pos-customer-name').value = '';
    document.getElementById('pos-customer-phone').value = '';
    document.getElementById('pos-customer-note').value = '';
    renderPosCart();

    if (posPaymentMethod === 'qris' && createdOrder) {
      await loadOrders();
      openQrisPaymentModal(createdOrder, {
        onPaid: async () => {
          await Promise.all([loadProducts(), loadOrders()]);
        },
        onChange: async () => {
          await Promise.all([loadProducts(), loadOrders()]);
        },
      });
    } else if (posPaymentMethod === 'debt') {
      showToast('Transaksi hutang dicatat sebagai piutang belum lunas', 'success');
      await Promise.all([loadProducts(), loadOrders()]);
    } else {
      const methodLabel = PAYMENT_LABEL[posPaymentMethod] || 'Tunai';
      showToast(`Transaksi ${methodLabel} berhasil dicatat!`, 'success');
      await Promise.all([loadProducts(), loadOrders()]);
    }
  } catch (err) {
    showToast(err.message || 'Gagal memproses transaksi', 'error');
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
    '<option value="">Pilih produk</option>' +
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

  const btn = document.getElementById('btn-apply-hpp');
  btn.disabled = true;
  try {
    await productsApi.update(productId, {
      hpp: lastHppCalc.hpp,
      price: lastHppCalc.sell,
    });
    showToast('HPP dan harga jual produk berhasil diperbarui!', 'success');
    await loadProducts();
  } catch (err) {
    showToast(err.message || 'Gagal menerapkan HPP', 'error');
  } finally {
    btn.disabled = false;
  }
});

// ─── Pesanan Masuk ─────────────────────────────────────────────────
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

function renderOrders() {
  const tbody = document.getElementById('orders-table-body');
  if (!tbody) return;

  if (!myOrders.length) {
    tbody.innerHTML = '<tr><td colspan="7" class="text-center text-muted">Belum ada pesanan masuk</td></tr>';
    return;
  }

  tbody.innerHTML = myOrders
    .map((o) => {
      const dateStr = new Date(o.createdAt).toLocaleDateString('id-ID', {
        day: '2-digit',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
      });
      const itemsHtml = (o.items || [])
        .map((i) => `${escapeHtml(i.name)} ×${i.quantity}`)
        .join(', ');
      const channelLabel = o.channel === 'pos' ? 'Kasir Mini' : 'Marketplace';
      const payLabel = PAYMENT_LABEL[o.paymentMethod] || o.paymentMethod || 'Tunai';
      const payStatus = o.paymentStatus ? String(o.paymentStatus).toUpperCase() : 'PAID';
      const payStatusText = PAYMENT_STATUS_LABEL[payStatus] || payStatus;
      const payBadge = PAYMENT_STATUS_BADGE[payStatus] || 'badge--neutral';
      const statusLabel = ORDER_STATUS_LABEL[o.status] || o.status;
      const statusBadge = ORDER_STATUS_BADGE[o.status] || 'badge--neutral';
      const isCancelled = o.status === 'cancelled';
      const isExpired = o.status === 'expired';
      const isQris = o.paymentMethod === 'qris';
      const isQrisUnpaid = isQris && payStatus !== 'PAID' && !isCancelled && !isExpired;
      const isDebtUnpaid = o.paymentMethod === 'debt' && payStatus === 'UNPAID' && !isCancelled && !isExpired;
      const awaitingTransfer = o.source === 'online' && o.paymentStatus === 'pending' && !isCancelled && !isExpired;

      return `
      <tr>
        <td style="white-space:nowrap">${dateStr}</td>
        <td>
          <strong>${escapeHtml(o.customerName || 'Pembeli')}</strong>
          <div class="text-muted" style="font-size:0.75rem">${channelLabel}${o.transactionCode ? ` · ${escapeHtml(o.transactionCode)}` : ''}</div>
        </td>
        <td style="max-width:240px">${itemsHtml}</td>
        <td>
          <div>${escapeHtml(payLabel)}</div>
          <span class="badge ${o.paymentStatus === 'paid' ? 'badge--success' : o.paymentStatus === 'pending' ? 'badge--warning' : payBadge}" style="margin-top:4px">${escapeHtml(o.paymentStatus === 'pending' ? 'Menunggu pembayaran' : o.paymentStatus === 'paid' ? 'Lunas' : payStatusText)}</span>
        </td>
        <td><strong>${formatCurrency(o.total)}</strong></td>
        <td><span class="badge ${statusBadge}">${escapeHtml(statusLabel)}</span></td>
        <td>
          <div class="flex gap-1" style="flex-wrap:wrap">
            ${
              awaitingTransfer
                ? `<button type="button" class="btn btn--primary btn--sm" data-confirm-payment="${escapeHtml(o.id)}">Konfirmasi pembayaran</button>`
                : ''
            }
            ${
              isQrisUnpaid
                ? `<button type="button" class="btn btn--primary btn--sm" data-open-qris="${escapeHtml(o.id)}">Cek QRIS</button>`
                : ''
            }
            ${
              isDebtUnpaid
                ? `<button type="button" class="btn btn--primary btn--sm" data-settle-debt="${escapeHtml(o.id)}">Lunasi</button>`
                : ''
            }
            ${
              o.status === 'pending' && !isQrisUnpaid && !awaitingTransfer
                ? `<button type="button" class="btn btn--outline btn--sm" data-order-status="${escapeHtml(o.id)}" data-next="confirmed">Konfirmasi</button>`
                : ''
            }
            ${
              o.status === 'confirmed' && !isDebtUnpaid
                ? `<button type="button" class="btn btn--outline btn--sm" data-order-status="${escapeHtml(o.id)}" data-next="completed">Selesai</button>`
                : ''
            }
            ${
              !isCancelled && !isExpired && o.source !== 'pos' && o.source !== 'online'
                ? `<button type="button" class="btn btn--danger btn--sm" data-order-cancel="${escapeHtml(o.id)}">Batalkan</button>`
                : isCancelled
                  ? '<span class="text-muted" style="font-size:0.78rem">Dibatalkan</span>'
                  : isExpired
                    ? '<span class="text-muted" style="font-size:0.78rem">Kedaluwarsa</span>'
                    : ''
            }
          </div>
        </td>
      </tr>
    `;
    })
    .join('');

  tbody.querySelectorAll('[data-open-qris]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const order = myOrders.find((x) => x.id === btn.dataset.openQris);
      if (!order) return;
      openQrisPaymentModal(order, {
        onPaid: async () => {
          await Promise.all([loadProducts(), loadOrders()]);
        },
        onChange: async () => {
          await Promise.all([loadProducts(), loadOrders()]);
        },
      });
    });
  });

  tbody.querySelectorAll('[data-settle-debt]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      if (!window.confirm('Tandai hutang ini sudah dibayar tunai?')) return;
      btn.disabled = true;
      try {
        await ordersApi.settleDebt(btn.dataset.settleDebt, { settlementMethod: 'cash' });
        showToast('Hutang berhasil dilunasi', 'success');
        await loadOrders();
      } catch (err) {
        showToast(err.message || 'Gagal melunasi hutang', 'error');
        btn.disabled = false;
      }
    });
  });

  tbody.querySelectorAll('[data-order-status]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      btn.disabled = true;
      try {
        await ordersApi.updateStatus(btn.dataset.orderStatus, btn.dataset.next);
        showToast('Status pesanan diperbarui', 'success');
        await loadOrders();
      } catch (err) {
        showToast(err.message, 'error');
        btn.disabled = false;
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

  tbody.querySelectorAll('[data-order-cancel]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      if (!window.confirm('Batalkan pesanan ini? Stok produk akan dikembalikan otomatis.')) return;
      btn.disabled = true;
      try {
        await ordersApi.updateStatus(btn.dataset.orderCancel, 'cancelled', 'Dibatalkan oleh UMKM');
        showToast('Pesanan dibatalkan & stok dikembalikan', 'success');
        await Promise.all([loadProducts(), loadOrders()]);
      } catch (err) {
        showToast(err.message, 'error');
        btn.disabled = false;
      }
    });
  });
}

async function loadPaymentProfile() {
  const form = document.getElementById('seller-payment-form');
  if (!form) return;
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

document.getElementById('btn-refresh-orders')?.addEventListener('click', loadOrders);

// Buka tab sesuai query string (?tab=pos)
const initTab = new URLSearchParams(window.location.search).get('tab');
if (initTab && ['products', 'pos', 'hpp', 'orders'].includes(initTab)) {
  switchTab(initTab);
}

loadProducts();
loadOrders();
loadPaymentProfile();
