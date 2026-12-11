import { renderNavbar } from '../../components/navbar.js';
import { productsApi } from '../../lib/api.js';
import { formatCurrency, getRole } from '../../lib/auth.js';
import { icon } from '../../components/icons.js';
import { formatStockPill } from '../../lib/stock-ui.js';
import { getSampleImageForCategory, resolveProductImageUrl } from '../../lib/sample-images.js';

const WEB_BASE = new URL('../../../', import.meta.url);
const productPagePath = new URL('product.html', WEB_BASE).pathname;
const storePagePath = new URL('store.html', WEB_BASE).pathname;

const role = getRole();
const roleDashboard =
  role === 'merchant'
    ? new URL('../../../umkm.html', import.meta.url).pathname
    : role === 'admin'
      ? new URL('../../../admin.html', import.meta.url).pathname
      : null;

if (roleDashboard) {
  window.location.replace(roleDashboard);
} else {
  renderNavbar('index');
}

const CATEGORY_ICONS = {
  Kuliner: 'store',
  Kriya: 'layers',
  Fesyen: 'package',
  Agro: 'leaf',
};

const CATEGORY_CLASSES = {
  Kuliner: 'home-product-thumb--food',
  Kriya: 'home-product-thumb--craft',
  Fesyen: 'home-product-thumb--fashion',
  Agro: 'home-product-thumb--farm',
};

const DEMO_PRODUCTS = [
  {
    id: 'prd_01',
    name: 'Keripik Singkong Rempah Nusantara',
    category: 'Kuliner',
    price: 22000,
    stock: 42,
    unit: 'pack',
    imageUrl: getSampleImageForCategory('Kuliner'),
    merchant: { businessName: 'Dapur Singkong Bu Siti', city: 'Yogyakarta' },
  },
  {
    id: 'prd_02',
    name: 'Nampan Anyaman Bambu Tali Natural',
    category: 'Kriya',
    price: 135000,
    stock: 18,
    unit: 'pcs',
    imageUrl: getSampleImageForCategory('Kriya'),
    merchant: { businessName: 'Anyaman Bambu Asri', city: 'Tasikmalaya' },
  },
  {
    id: 'prd_03',
    name: 'Syal Batik Tulis Pewarna Indigo',
    category: 'Fesyen',
    price: 185000,
    stock: 4,
    unit: 'pcs',
    imageUrl: getSampleImageForCategory('Fesyen'),
    merchant: { businessName: 'Batik Tulis Lestari', city: 'Solo' },
  },
  {
    id: 'prd_04',
    name: 'Madu Hutan Multiflora Panen Lestari',
    category: 'Agro',
    price: 98000,
    stock: 28,
    unit: 'botol',
    imageUrl: getSampleImageForCategory('Agro'),
    merchant: { businessName: 'Madu Hutan Nusantara', city: 'Lampung' },
  },
  {
    id: 'prd_05',
    name: 'Kopi Arabika Gayo Sangrai Medium',
    category: 'Kuliner',
    price: 88000,
    stock: 34,
    unit: 'pack',
    imageUrl: getSampleImageForCategory('Kuliner'),
    merchant: { businessName: 'Kopi Lereng Gayo', city: 'Aceh Tengah' },
  },
  {
    id: 'prd_06',
    name: 'Cangkir Terakota Kasongan Glasir Matte',
    category: 'Kriya',
    price: 145000,
    stock: 3,
    unit: 'set',
    imageUrl: getSampleImageForCategory('Kriya'),
    merchant: { businessName: 'Gerabah Kasongan Jaya', city: 'Bantul' },
  },
];

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function renderSkeletons(count = 6) {
  const grid = document.getElementById('featured-products');
  if (!grid) return;

  grid.innerHTML = Array.from({ length: count })
    .map(
      () => `
      <div class="neu-card skeleton-card" aria-hidden="true">
        <div class="skeleton-block" style="height:144px;"></div>
        <div class="skeleton-block" style="height:18px;width:45%;"></div>
        <div class="skeleton-block" style="height:22px;width:85%;"></div>
        <div class="skeleton-block" style="height:36px;width:100%;"></div>
      </div>
    `
    )
    .join('');
}

function stockBadgeHtml(product) {
  return formatStockPill(product);
}

function renderProductMedia(product) {
  const catIcon = CATEGORY_ICONS[product.category] || 'package';
  const categoryClass = CATEGORY_CLASSES[product.category] || '';
  const fallbackHtml = `
    <div class="home-product-thumb__fallback">
      ${icon(catIcon)}
      <span class="text-xs text-muted">${escapeHtml(product.category || 'Produk')}</span>
    </div>
  `;

  const resolvedImg = resolveProductImageUrl(product.imageUrl, WEB_BASE);
  if (!resolvedImg) {
    return `<div class="home-product-thumb ${categoryClass}">${fallbackHtml}</div>`;
  }

  return `
    <div class="home-product-thumb ${categoryClass}">
      <img src="${escapeHtml(resolvedImg)}" alt="${escapeHtml(product.name)}" loading="lazy" data-fallback-cat="${escapeHtml(catIcon)}" />
    </div>
  `;
}

function attachImageFallbacks(container) {
  container.querySelectorAll('img[data-fallback-cat]').forEach((img) => {
    img.addEventListener('error', () => {
      const catIcon = img.dataset.fallbackCat || 'package';
      const parent = img.parentElement;
      if (parent) {
        parent.innerHTML = `
          <div class="home-product-thumb__fallback">
            ${icon(catIcon)}
          </div>
        `;
      }
    });
  });
}

function renderProducts(products, { preview = false } = {}) {
  const grid = document.getElementById('featured-products');
  if (!grid) return;

  if (!Array.isArray(products) || products.length === 0) {
    grid.innerHTML = `
      <div class="catalog-empty">
        <strong>Belum ada produk di kategori ini.</strong>
        <span>Coba kategori lain dulu.</span>
      </div>
    `;
    return;
  }

  grid.innerHTML = products
    .slice(0, 6)
    .map((p) => {
      const storeName = p.merchant?.businessName || 'UMKM Mitra';
      const city = p.merchant?.city || 'Indonesia';
      const verifiedBadge = !preview && p.merchant?.verified
        ? `<span class="badge badge--primary">${icon('shieldCheck')} Terverifikasi</span>`
        : '';
      const previewBadge = preview
        ? '<span class="badge badge--preview">Contoh</span>'
        : '';
      const productUrl = `${productPagePath}?id=${encodeURIComponent(p.id)}`;
      const productAction = preview
        ? '<span class="home-product-action">Pratinjau katalog</span>'
        : `<a href="${productUrl}" class="btn btn--outline btn--sm">Lihat produk</a>`;
      const storeLabel = `${escapeHtml(storeName)} &middot; ${escapeHtml(city)}`;
      const storeHtml = !preview && p.merchant?.id
        ? `<a href="${storePagePath}?id=${encodeURIComponent(p.merchant.id)}" class="home-product-store-link">${storeLabel}</a>`
        : storeLabel;
      const mediaHtml = preview
        ? renderProductMedia(p)
        : `<a href="${productUrl}" class="home-product-link">${renderProductMedia(p)}</a>`;
      const titleHtml = preview
        ? escapeHtml(p.name)
        : `<a href="${productUrl}" class="home-product-link">${escapeHtml(p.name)}</a>`;

      return `
        <article class="home-product-card">
          ${mediaHtml}

          <div class="home-product-meta">
            <span class="badge badge--neutral">${escapeHtml(p.category || 'Umum')}</span>
            ${previewBadge}
            ${verifiedBadge}
          </div>

          <h3 class="home-product-title">${titleHtml}</h3>

          <div class="home-product-store">
            ${icon('mapPin')}
            <span>${storeHtml}</span>
          </div>

          <div class="home-product-footer">
            <div class="home-product-price-row">
              <div class="home-product-price mono-num">${formatCurrency(p.price)}</div>
              ${stockBadgeHtml(p)}
            </div>
            ${productAction}
          </div>
        </article>
      `;
    })
    .join('');

  attachImageFallbacks(grid);
}

function showCatalogPreview(category) {
  const note = document.getElementById('catalog-note');
  if (note) {
    note.textContent = 'Layanan katalog belum aktif. Produk di bawah ini hanya contoh, bukan stok atau pesanan aktif.';
    note.hidden = false;
  }
  const products = category === 'Semua'
    ? DEMO_PRODUCTS
    : DEMO_PRODUCTS.filter((product) => product.category === category);
  renderProducts(products, { preview: true });
}

async function fetchProductsByCategory(category = 'Semua') {
  renderSkeletons(6);
  const params = { limit: 6 };
  if (category && category !== 'Semua') {
    params.category = category;
  }

  try {
    const res = await productsApi.list(params);
    const note = document.getElementById('catalog-note');
    if (note) note.hidden = true;
    renderProducts(res?.data || []);
  } catch {
    showCatalogPreview(category);
  }
}

function bindCategoryFilters() {
  const filterWrap = document.getElementById('category-filters');
  if (!filterWrap) return;

  filterWrap.addEventListener('click', (event) => {
    const btn = event.target.closest('button[data-category]');
    if (!btn) return;

    filterWrap.querySelectorAll('button[data-category]').forEach((item) => {
      const isCurrent = item === btn;
      item.classList.toggle('is-active', isCurrent);
      item.setAttribute('aria-pressed', String(isCurrent));
    });

    const category = btn.dataset.category || 'Semua';
    fetchProductsByCategory(category);
  });
}

async function initHome() {
  bindCategoryFilters();
  renderSkeletons(6);

  try {
    const res = await productsApi.list({ limit: 6 });
    const note = document.getElementById('catalog-note');
    if (note) note.hidden = true;
    renderProducts(res?.data || []);
  } catch {
    showCatalogPreview('Semua');
  }
}

if (!roleDashboard) {
  initHome();
}
