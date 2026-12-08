import { renderNavbar } from '../../components/navbar.js';
import { productsApi } from '../../lib/api.js';
import { formatCurrency } from '../../lib/auth.js';
import { icon } from '../../components/icons.js';
import { getSampleImageForCategory, resolveProductImageUrl } from '../../lib/sample-images.js';

const WEB_BASE = new URL('../../../', import.meta.url);
const marketPagePath = new URL('market.html', WEB_BASE).pathname;

renderNavbar('index');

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
    imageUrl: getSampleImageForCategory('Kuliner'),
    merchant: { businessName: 'Dapur Singkong Bu Siti', city: 'Yogyakarta' },
  },
  {
    id: 'prd_02',
    name: 'Nampan Anyaman Bambu Tali Natural',
    category: 'Kriya',
    price: 135000,
    imageUrl: getSampleImageForCategory('Kriya'),
    merchant: { businessName: 'Anyaman Bambu Asri', city: 'Tasikmalaya' },
  },
  {
    id: 'prd_03',
    name: 'Syal Batik Tulis Pewarna Indigo',
    category: 'Fesyen',
    price: 185000,
    imageUrl: getSampleImageForCategory('Fesyen'),
    merchant: { businessName: 'Batik Tulis Lestari', city: 'Solo' },
  },
  {
    id: 'prd_04',
    name: 'Madu Hutan Multiflora Panen Lestari',
    category: 'Agro',
    price: 98000,
    imageUrl: getSampleImageForCategory('Agro'),
    merchant: { businessName: 'Madu Hutan Nusantara', city: 'Lampung' },
  },
  {
    id: 'prd_05',
    name: 'Kopi Arabika Gayo Sangrai Medium',
    category: 'Kuliner',
    price: 88000,
    imageUrl: getSampleImageForCategory('Kuliner'),
    merchant: { businessName: 'Kopi Lereng Gayo', city: 'Aceh Tengah' },
  },
  {
    id: 'prd_06',
    name: 'Cangkir Terakota Kasongan Glasir Matte',
    category: 'Kriya',
    price: 145000,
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
  const stock = Number(product.stock || 0);
  const minAlert = Number(product.minStockAlert ?? 5);

  if (stock <= 0) {
    return '<span class="badge badge--danger">Habis</span>';
  }
  if (stock <= minAlert) {
    return `<span class="badge badge--accent">Stok Menipis (${stock})</span>`;
  }
  return `<span class="badge badge--primary">Stok ${stock} ${escapeHtml(product.unit || 'pcs')}</span>`;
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
      const productAction = preview
        ? '<span class="home-product-action">Pratinjau katalog</span>'
        : `<a href="${marketPagePath}?product=${encodeURIComponent(p.id)}" class="btn btn--outline btn--sm">Lihat etalase</a>`;

      return `
        <article class="home-product-card">
          ${renderProductMedia(p)}

          <div class="home-product-meta">
            <span class="badge badge--neutral">${escapeHtml(p.category || 'Umum')}</span>
            ${previewBadge}
            ${verifiedBadge}
          </div>

          <h3 class="home-product-title">${escapeHtml(p.name)}</h3>

          <div class="home-product-store">
            ${icon('mapPin')}
            <span>${escapeHtml(storeName)} &middot; ${escapeHtml(city)}</span>
          </div>

          <div class="home-product-footer">
            <div>
              <div class="home-product-price mono-num">${formatCurrency(p.price)}</div>
              <div class="home-product-stock">${preview ? 'Contoh produk' : stockBadgeHtml(p)}</div>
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

initHome();
