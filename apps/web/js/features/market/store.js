import { renderNavbar } from '../../components/navbar.js';
import { merchantsApi } from '../../lib/api.js';
import { formatCurrency, getRole, getUser } from '../../lib/auth.js';
import { icon } from '../../components/icons.js';
import { showToast } from '../../components/ui.js';
import { resolveProductImageUrl } from '../../lib/sample-images.js';
import { escapeHtml, formatStockPill } from '../../lib/stock-ui.js';
import { addToCart } from './cart.js';
import { setupCartModal } from './cart-modal.js';

const WEB_BASE = new URL('../../../', import.meta.url);

renderNavbar('market');

const storeId = new URLSearchParams(window.location.search).get('id');
const sellerDirectoryRedirect = getRole() === 'merchant' && !storeId;
const viewEl = document.getElementById('store-view');
const breadcrumbEl = document.getElementById('store-breadcrumb');

const cartUi = setupCartModal({
  onCheckoutSuccess: () => (storeId ? loadStore() : Promise.resolve()),
});

function attachImageFallbacks(container) {
  container.querySelectorAll('img[data-fallback-icon]').forEach((img) => {
    img.addEventListener('error', () => {
      const parent = img.parentElement;
      if (parent) parent.innerHTML = icon(img.dataset.fallbackIcon || 'package');
    });
  });
}

function imageBlock(imageUrl, name, className) {
  const resolved = resolveProductImageUrl(imageUrl, WEB_BASE);
  if (!resolved) return `<div class="${className}">${icon('package')}</div>`;
  return `<div class="${className}"><img src="${escapeHtml(resolved)}" alt="${escapeHtml(name)}" loading="lazy" data-fallback-icon="package" /></div>`;
}

// ─── Directory mode ────────────────────────────────────────────────
let allMerchants = [];

function renderDirectory() {
  const q = (document.getElementById('dir-search')?.value || '').toLowerCase().trim();
  const cat = document.getElementById('dir-category')?.value || '';
  const grid = document.getElementById('dir-grid');

  const filtered = allMerchants.filter((m) => {
    const matchesQ =
      !q ||
      [m.businessName, m.city, m.category, m.description].some((f) =>
        String(f || '').toLowerCase().includes(q)
      );
    const matchesCat =
      !cat || m.category === cat || (m.categories || []).includes(cat);
    return matchesQ && matchesCat;
  });

  if (!filtered.length) {
    grid.innerHTML = '<div class="empty">Tidak ada toko yang cocok</div>';
    return;
  }

  grid.innerHTML = filtered
    .map(
      (m) => `
    <article class="card store-dir-card">
      ${imageBlock(m.sampleImageUrl, m.businessName, 'store-dir-card__thumb')}
      <div class="store-dir-card__body">
        <div class="flex gap-2" style="flex-wrap:wrap">
          <span class="badge badge--neutral">${escapeHtml(m.category)}</span>
          ${m.verified ? `<span class="badge badge--primary">${icon('shieldCheck')} Terverifikasi</span>` : ''}
        </div>
        <h3 class="card__title mt-2">${escapeHtml(m.businessName)}</h3>
        <div class="card__meta">${icon('mapPin')} ${escapeHtml(m.city)}</div>
        ${m.description ? `<p class="card__meta mt-2">${escapeHtml(m.description)}</p>` : ''}
        <p class="text-muted mt-2" style="font-size:0.8rem">${m.productCount} produk · ${m.totalStock} stok siap kirim</p>
        <a href="./store.html?id=${encodeURIComponent(m.id)}" class="btn btn--primary btn--sm mt-4">Buka Etalase Toko <span class="btn__arrow" aria-hidden="true">→</span></a>
      </div>
    </article>
  `
    )
    .join('');
  attachImageFallbacks(grid);
}

async function loadDirectory() {
  document.title = 'Daftar Toko UMKM — KaryaLoka';
  breadcrumbEl.innerHTML = `<a href="./index.html">Beranda</a><span>/</span><a href="./market.html">Etalase</a><span>/</span><strong>Daftar Toko</strong>`;

  try {
    const { data } = await merchantsApi.list();
    allMerchants = data || [];
  } catch (err) {
    viewEl.innerHTML = `<div class="empty">Gagal memuat toko: ${escapeHtml(err.message)}</div>`;
    return;
  }

  const categories = Array.from(
    new Set(allMerchants.flatMap((m) => [m.category, ...(m.categories || [])]).filter(Boolean))
  ).sort();

  viewEl.innerHTML = `
    <div class="page__header">
      <p class="page__kicker">Jelajahi pelaku usaha</p>
      <h1 class="page__title">Etalase Toko UMKM</h1>
      <p class="page__subtitle">Kunjungi etalase setiap toko dan lihat stok yang tersedia</p>
    </div>
    <div class="flex gap-3 mb-6" style="flex-wrap:wrap">
      <label class="sr-only" for="dir-search">Cari toko atau kota</label>
      <input type="search" class="form-input" id="dir-search" placeholder="Cari toko atau kota…" style="max-width:280px" />
      <label class="sr-only" for="dir-category">Filter kategori toko</label>
      <select class="form-select" id="dir-category" style="max-width:200px">
        <option value="">Semua kategori</option>
        ${categories.map((c) => `<option>${escapeHtml(c)}</option>`).join('')}
      </select>
    </div>
    <div class="store-directory-grid" id="dir-grid"></div>
  `;

  document.getElementById('dir-search').addEventListener('input', renderDirectory);
  document.getElementById('dir-category').addEventListener('change', renderDirectory);
  renderDirectory();
}

// ─── Single storefront mode ────────────────────────────────────────
let storeData = null;
const filters = { q: '', category: '', inStockOnly: false };

function renderStoreProducts() {
  const grid = document.getElementById('store-products');
  if (!grid) return;

  const q = filters.q.toLowerCase().trim();
  const filtered = storeData.products.filter((p) => {
    if (q && !`${p.name} ${p.description || ''}`.toLowerCase().includes(q)) return false;
    if (filters.category && p.category !== filters.category) return false;
    if (filters.inStockOnly && Number(p.stock || 0) <= 0) return false;
    return true;
  });

  if (!filtered.length) {
    grid.innerHTML = '<div class="empty">Tidak ada produk yang cocok</div>';
    return;
  }

  grid.innerHTML = filtered
    .map((p) => {
      const url = `./product.html?id=${encodeURIComponent(p.id)}`;
      return `
      <div class="card product-card">
        <a href="${url}" class="product-card__link">${imageBlock(p.imageUrl, p.name, 'product-card__image')}</a>
        <div class="product-card__body">
          <a href="${url}" class="product-card__link"><div class="product-card__name">${escapeHtml(p.name)}</div></a>
          <div class="product-card__merchant">${escapeHtml(p.category || 'Umum')}</div>
          <div class="product-card__price-row">
            <div class="product-card__price">${formatCurrency(p.price)}</div>
            ${formatStockPill(p)}
          </div>
          <div class="product-card__footer">
            <a href="${url}" class="btn btn--outline btn--sm">Detail</a>
            <button class="btn btn--primary btn--sm" data-add="${escapeHtml(p.id)}" ${p.stock <= 0 || !p.purchasable ? 'disabled' : ''}>
              ${!p.purchasable ? 'Tidak tersedia' : p.stock <= 0 ? 'Habis' : '+ Keranjang'}
            </button>
          </div>
        </div>
      </div>`;
    })
    .join('');

  attachImageFallbacks(grid);
  grid.querySelectorAll('[data-add]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const product = storeData.products.find((p) => p.id === btn.dataset.add);
      if (!product) return;
      if (!addToCart(product)) {
        showToast(`Stok ${product.name} tidak mencukupi untuk jumlah di keranjang.`, 'error');
        return;
      }
      cartUi.updateCartBadge();
      showToast(`${product.name} ditambahkan`, 'success');
    });
  });
}

const COLLAB_TYPE_LABEL = {
  bundle: 'Paket Bundle',
  supply: 'Rantai Pasok',
  event: 'Event Bersama',
  procurement: 'Pengadaan Bersama',
};

function renderStore() {
  const { merchant, collaborations } = storeData;
  document.title = `${merchant.businessName} — Etalase Toko KaryaLoka`;
  breadcrumbEl.innerHTML = `
    <a href="./index.html">Beranda</a><span>/</span>
    <a href="./market.html">Etalase</a><span>/</span>
    <a href="./store.html">Daftar Toko</a><span>/</span>
    <strong>${escapeHtml(merchant.businessName)}</strong>
  `;

  const collabHtml = collaborations?.length
    ? `
    <section class="mt-8">
      <h2 class="font-semibold mb-4">Kolaborasi Toko Ini</h2>
      <div class="flex gap-2" style="flex-wrap:wrap">
        ${collaborations
          .map(
            (c) =>
              `<a href="./collab.html" class="badge badge--info">${escapeHtml(c.title)} · ${escapeHtml(COLLAB_TYPE_LABEL[c.type] || c.type)}</a>`
          )
          .join('')}
      </div>
    </section>`
    : '';

  viewEl.innerHTML = `
    <section class="store-hero">
      <div class="store-hero__main">
        <div class="flex gap-2" style="flex-wrap:wrap">
          <span class="badge badge--neutral">${escapeHtml(merchant.category)}</span>
          ${merchant.verified ? `<span class="badge badge--primary">${icon('shieldCheck')} Terverifikasi</span>` : ''}
        </div>
          ${merchant.purchasable === false ? '<p class="badge badge--warning mt-2">Toko sedang disuspend; pesanan baru tidak tersedia.</p>' : ''}
        <h1 class="store-hero__title">${escapeHtml(merchant.businessName)}</h1>
        <div class="card__meta">${icon('mapPin')} ${escapeHtml(merchant.city)}</div>
        ${merchant.description ? `<p class="store-hero__desc">${escapeHtml(merchant.description)}</p>` : ''}
        <div class="flex gap-3" style="flex-wrap:wrap;margin-top:var(--space-4)">
          <button type="button" class="btn btn--outline btn--sm" id="btn-copy-store">Salin Tautan Toko</button>
          ${getRole() === 'merchant' ? '' : '<a href="./store.html" class="btn btn--ghost btn--sm">Semua Toko</a>'}
        </div>
      </div>
      <div class="store-hero__stats">
        <div class="store-stat"><div class="store-stat__value">${merchant.productCount}</div><div class="store-stat__label">Produk</div></div>
        <div class="store-stat"><div class="store-stat__value">${merchant.inStockCount}</div><div class="store-stat__label">Siap Kirim</div></div>
        <div class="store-stat"><div class="store-stat__value">${merchant.totalStock}</div><div class="store-stat__label">Total Stok</div></div>
      </div>
    </section>

    <div class="flex gap-3 mb-6" style="flex-wrap:wrap;align-items:center">
      <label class="sr-only" for="store-search">Cari produk di toko ini</label>
      <input type="search" class="form-input" id="store-search" placeholder="Cari produk di toko ini…" style="max-width:260px" />
      <label class="sr-only" for="store-category">Filter kategori produk toko</label>
      <select class="form-select" id="store-category" style="max-width:200px">
        <option value="">Semua kategori</option>
        ${(merchant.categories || []).map((c) => `<option>${escapeHtml(c)}</option>`).join('')}
      </select>
      <label class="flex items-center gap-2" style="font-size:0.85rem;font-weight:600">
        <input type="checkbox" id="store-instock" /> Hanya berstok
      </label>
    </div>

    <div class="product-grid" id="store-products"></div>
    ${collabHtml}
  `;

  document.getElementById('store-search').addEventListener('input', (e) => {
    filters.q = e.target.value;
    renderStoreProducts();
  });
  document.getElementById('store-category').addEventListener('change', (e) => {
    filters.category = e.target.value;
    renderStoreProducts();
  });
  document.getElementById('store-instock').addEventListener('change', (e) => {
    filters.inStockOnly = e.target.checked;
    renderStoreProducts();
  });
  document.getElementById('btn-copy-store').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      showToast('Tautan toko disalin', 'success');
    } catch {
      showToast('Gagal menyalin tautan', 'error');
    }
  });

  renderStoreProducts();
}

async function loadStore() {
  try {
    const { data } = await merchantsApi.get(storeId);
    storeData = data;
    renderStore();
  } catch (err) {
    breadcrumbEl.innerHTML = `<a href="./index.html">Beranda</a><span>/</span><a href="./store.html">Daftar Toko</a>`;
    viewEl.innerHTML = `
      <div class="empty">
        <p style="margin-bottom:12px">${err.status === 404 ? 'Toko tidak ditemukan.' : `Gagal memuat toko: ${escapeHtml(err.message)}`}</p>
        <a href="./store.html" class="btn btn--primary btn--sm">Lihat Semua Toko</a>
      </div>`;
  }
}

if (sellerDirectoryRedirect) {
  const user = getUser();
  window.location.replace(`./store.html?id=${encodeURIComponent(user.id)}`);
} else if (storeId) {
  loadStore();
} else {
  loadDirectory();
}
