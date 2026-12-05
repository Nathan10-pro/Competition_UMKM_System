import { renderNavbar } from '../../components/navbar.js';
import { cashflowApi, productsApi } from '../../lib/api.js';
import { formatCurrency } from '../../lib/auth.js';
import { icon } from '../../components/icons.js';

const WEB_BASE = new URL('../../../', import.meta.url);
const marketPagePath = new URL('market.html', WEB_BASE).pathname;

renderNavbar('index');

const CATEGORY_ICONS = {
  Kuliner: 'store',
  Kriya: 'layers',
  Fesyen: 'package',
  Agro: 'leaf',
};

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function hydrateStaticIcons() {
  const map = {
    'hero-badge-icon': 'layers',
    'icon-kpi-revenue': 'trendingUp',
    'icon-kpi-umkms': 'store',
    'icon-kpi-orders': 'package',
    'icon-kpi-margin': 'calculator',
    'pillar-icon-1': 'shieldCheck',
    'pillar-icon-2': 'calculator',
    'pillar-icon-3': 'trendingUp',
  };

  for (const [elId, iconName] of Object.entries(map)) {
    const el = document.getElementById(elId);
    if (el) el.innerHTML = icon(iconName);
  }
}

function setApiStatus(isOnline) {
  const pill = document.getElementById('api-status-pill');
  const text = document.getElementById('api-status-text');
  if (!pill || !text) return;

  pill.classList.remove('is-online', 'is-offline');
  if (isOnline) {
    pill.classList.add('is-online');
    text.textContent = 'API Terhubung';
  } else {
    pill.classList.add('is-offline');
    text.textContent = 'API Tidak Terjangkau';
  }
}

function renderImpactMetrics(impact) {
  const revEl = document.getElementById('kpi-revenue');
  const umkmEl = document.getElementById('kpi-umkms');
  const orderEl = document.getElementById('kpi-orders');
  const marginEl = document.getElementById('kpi-margin');

  if (!impact) {
    if (revEl) revEl.textContent = '-';
    if (umkmEl) umkmEl.textContent = '-';
    if (orderEl) orderEl.textContent = '-';
    if (marginEl) marginEl.textContent = '-';
    return;
  }

  if (revEl) revEl.textContent = formatCurrency(impact.totalRevenue || 0);
  if (umkmEl) umkmEl.textContent = `${Number(impact.activeUmkms || 0)} Usaha`;
  if (orderEl) orderEl.textContent = `${Number(impact.totalOrders || 0)} Order`;
  if (marginEl) marginEl.textContent = `${Number(impact.avgMarginPct || 0)}%`;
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
  const fallbackHtml = `
    <div class="home-product-thumb__fallback">
      ${icon(catIcon)}
      <span class="text-xs text-muted">${escapeHtml(product.category || 'Produk')}</span>
    </div>
  `;

  if (!product.imageUrl) {
    return `<div class="home-product-thumb">${fallbackHtml}</div>`;
  }

  return `
    <div class="home-product-thumb">
      <img src="${escapeHtml(product.imageUrl)}" alt="${escapeHtml(product.name)}" loading="lazy" data-fallback-cat="${escapeHtml(catIcon)}" />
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

function renderProducts(products) {
  const grid = document.getElementById('featured-products');
  if (!grid) return;

  if (!Array.isArray(products) || products.length === 0) {
    grid.innerHTML =
      '<div class="empty" style="grid-column:1/-1;">Belum ada produk pada kategori ini.</div>';
    return;
  }

  grid.innerHTML = products
    .slice(0, 6)
    .map((p) => {
      const storeName = p.merchant?.businessName || 'UMKM Mitra';
      const city = p.merchant?.city || 'Indonesia';
      const verifiedBadge = p.merchant?.verified
        ? `<span class="badge badge--primary">${icon('shieldCheck')} Terverifikasi</span>`
        : '';

      return `
        <article class="neu-card neu-card--interactive home-product-card">
          ${renderProductMedia(p)}

          <div class="home-product-meta">
            <span class="badge badge--neutral">${escapeHtml(p.category || 'Umum')}</span>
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
              <div style="margin-top:4px;">${stockBadgeHtml(p)}</div>
            </div>
            <a href="${marketPagePath}?product=${encodeURIComponent(p.id)}" class="btn btn--outline btn--sm">
              Lihat di Etalase
            </a>
          </div>
        </article>
      `;
    })
    .join('');

  attachImageFallbacks(grid);
}

function renderProductsFallbackMessage() {
  const grid = document.getElementById('featured-products');
  if (!grid) return;
  grid.innerHTML = `
    <div class="empty" style="grid-column:1/-1;">
      <p style="font-weight:600;color:var(--ink);">Data sementara tidak dapat dimuat</p>
      <p class="text-sm text-muted" style="margin-top:6px;">
        Server API KaryaLoka sedang tidak terjangkau. Silakan coba muat ulang beberapa saat lagi.
      </p>
    </div>
  `;
}

async function fetchProductsByCategory(category = 'Semua') {
  renderSkeletons(6);
  const params = { limit: 6 };
  if (category && category !== 'Semua') {
    params.category = category;
  }

  try {
    const res = await productsApi.list(params);
    renderProducts(res?.data || []);
    setApiStatus(true);
  } catch {
    setApiStatus(false);
    renderProductsFallbackMessage();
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
  hydrateStaticIcons();
  bindCategoryFilters();
  renderSkeletons(6);

  const [impactResult, productsResult] = await Promise.allSettled([
    cashflowApi.impact(),
    productsApi.list({ limit: 6 }),
  ]);

  const impactOk = impactResult.status === 'fulfilled';
  const productsOk = productsResult.status === 'fulfilled';

  setApiStatus(impactOk || productsOk);

  if (impactOk) {
    renderImpactMetrics(impactResult.value?.data);
  } else {
    renderImpactMetrics(null);
  }

  if (productsOk) {
    renderProducts(productsResult.value?.data || []);
  } else {
    renderProductsFallbackMessage();
  }
}

initHome();
