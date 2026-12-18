import { renderNavbar } from '../../components/navbar.js';
import { productsApi } from '../../lib/api.js';
import { formatCurrency } from '../../lib/auth.js';
import { icon } from '../../components/icons.js';
import { showToast, openModal } from '../../components/ui.js';
import { resolveProductImageUrl } from '../../lib/sample-images.js';
import { escapeHtml, formatStockPill } from '../../lib/stock-ui.js';
import { addToCart } from './cart.js';
import { setupCartModal } from './cart-modal.js';

const WEB_BASE = new URL('../../../', import.meta.url);

renderNavbar('market');

const productId = new URLSearchParams(window.location.search).get('id');
const showcaseEl = document.getElementById('product-showcase');
const breadcrumbEl = document.getElementById('product-breadcrumb');

let currentProduct = null;

const cartUi = setupCartModal({
  onCheckoutSuccess: () => loadProduct(),
});

function renderEmpty(message) {
  breadcrumbEl.innerHTML = `<a href="./index.html">Beranda</a><span>/</span><a href="./market.html">Etalase</a>`;
  showcaseEl.innerHTML = `
    <div class="empty">
      <p style="margin-bottom:12px">${escapeHtml(message)}</p>
      <a href="./market.html" class="btn btn--primary btn--sm">Kembali ke Etalase</a>
    </div>
  `;
  document.getElementById('store-more-section').style.display = 'none';
}

function renderImage(product) {
  const resolved = resolveProductImageUrl(product.imageUrl, WEB_BASE);
  if (!resolved) {
    return `<div class="showcase-media">${icon('package')}</div>`;
  }
  return `
    <div class="showcase-media">
      <img src="${escapeHtml(resolved)}" alt="${escapeHtml(product.name)}" data-fallback-icon="package" />
    </div>
  `;
}

function attachImageFallbacks(container) {
  container.querySelectorAll('img[data-fallback-icon]').forEach((img) => {
    img.addEventListener('error', () => {
      const parent = img.parentElement;
      if (parent) parent.innerHTML = icon(img.dataset.fallbackIcon || 'package');
    });
  });
}

function renderProduct(product) {
  currentProduct = product;
  document.title = `${product.name} — KaryaLoka`;

  const merchant = product.merchant;
  const stock = Math.max(0, Number(product.stock || 0));
  const purchasable = product.purchasable !== false;
  const storeUrl = merchant?.id ? `./store.html?id=${encodeURIComponent(merchant.id)}` : './store.html';

  breadcrumbEl.innerHTML = `
    <a href="./index.html">Beranda</a><span>/</span>
    <a href="./market.html">Etalase</a><span>/</span>
    ${merchant ? `<a href="${storeUrl}">${escapeHtml(merchant.businessName)}</a><span>/</span>` : ''}
    <strong>${escapeHtml(product.name)}</strong>
  `;

  const stockStatus = !purchasable
    ? 'Toko sedang disuspend'
    : stock <= 0
      ? 'Habis'
      : stock <= Number(product.minStockAlert ?? 5)
        ? 'Hampir habis'
        : 'Tersedia';

  showcaseEl.innerHTML = `
    <div class="showcase-grid">
      ${renderImage(product)}
      <div class="showcase-info">
        <div class="flex gap-2" style="flex-wrap:wrap">
          <span class="badge badge--neutral">${escapeHtml(product.category || 'Umum')}</span>
          ${merchant?.verified ? `<span class="badge badge--primary">${icon('shieldCheck')} Terverifikasi</span>` : ''}
        </div>
        <h1 class="showcase-title">${escapeHtml(product.name)}</h1>
        <div class="showcase-price-row">
          <div class="showcase-price">${formatCurrency(product.price)}</div>
          ${formatStockPill(product)}
        </div>
        <p class="showcase-desc">${escapeHtml(product.description || 'Belum ada deskripsi produk.')}</p>
        <div class="showcase-chips">
          <span class="badge badge--info">Kategori: ${escapeHtml(product.category || 'Umum')}</span>
          <span class="badge badge--info">Satuan: ${escapeHtml(product.unit || 'pcs')}</span>
          <span class="badge badge--info">Status: ${stockStatus}</span>
        </div>

        <div class="showcase-qty">
          <label class="form-label" for="qty-input">Jumlah</label>
          <div class="flex items-center gap-2">
            <button type="button" class="btn btn--outline btn--sm" id="qty-minus" ${stock <= 0 || !purchasable ? 'disabled' : ''}>${icon('minus')}</button>
            <input type="number" class="form-input" id="qty-input" value="1" min="1" max="${stock}" style="width:84px;text-align:center" ${stock <= 0 || !purchasable ? 'disabled' : ''} />
            <button type="button" class="btn btn--outline btn--sm" id="qty-plus" ${stock <= 0 || !purchasable ? 'disabled' : ''}>${icon('plus')}</button>
            <span class="text-muted" style="font-size:0.8rem">maks. ${stock} ${escapeHtml(product.unit || 'pcs')}</span>
          </div>
        </div>

        <div class="flex gap-3" style="flex-wrap:wrap;margin-top:var(--space-4)">
          <button type="button" class="btn btn--primary" id="btn-add-cart" ${stock <= 0 || !purchasable ? 'disabled' : ''}>
            ${!purchasable ? 'Tidak tersedia' : stock <= 0 ? 'Stok Habis' : '+ Tambah ke Keranjang'}
          </button>
          <button type="button" class="btn btn--secondary" id="btn-buy-now" ${stock <= 0 || !purchasable ? 'disabled' : ''}>Beli Sekarang</button>
        </div>

        ${
          merchant
            ? `
        <div class="showcase-store-card">
          <div class="card__title">${escapeHtml(merchant.businessName)}</div>
          <div class="card__meta">${escapeHtml(merchant.city || '')} · ${escapeHtml(merchant.category || 'Umum')}</div>
          ${merchant.description ? `<p class="card__meta mt-2">${escapeHtml(merchant.description)}</p>` : ''}
          <a href="${storeUrl}" class="btn btn--outline btn--sm mt-4">Kunjungi Etalase Toko <span class="btn__arrow" aria-hidden="true">→</span></a>
        </div>`
            : ''
        }
      </div>
    </div>
  `;

  attachImageFallbacks(showcaseEl);
  wireQuantityAndCart(stock, purchasable);
}

function clampQty(stock) {
  const input = document.getElementById('qty-input');
  const val = Math.max(1, Math.min(stock, Math.floor(Number(input.value) || 1)));
  input.value = val;
  return val;
}

function addProductToCart(product, quantity) {
  if (!addToCart(product, quantity)) {
    showToast(`Stok ${product.name} tidak mencukupi untuk jumlah di keranjang.`, 'error');
    return false;
  }
  cartUi.updateCartBadge();
  return true;
}

function wireQuantityAndCart(stock, purchasable) {
  if (stock <= 0 || !purchasable) return;
  const input = document.getElementById('qty-input');

  document.getElementById('qty-minus').addEventListener('click', () => {
    input.value = Number(input.value) - 1;
    clampQty(stock);
  });
  document.getElementById('qty-plus').addEventListener('click', () => {
    input.value = Number(input.value) + 1;
    clampQty(stock);
  });
  input.addEventListener('change', () => clampQty(stock));

  document.getElementById('btn-add-cart').addEventListener('click', () => {
    if (!addProductToCart(currentProduct, clampQty(stock))) return;
    showToast(`${currentProduct.name} ditambahkan ke keranjang`, 'success');
  });

  document.getElementById('btn-buy-now').addEventListener('click', () => {
    if (!addProductToCart(currentProduct, clampQty(stock))) return;
    cartUi.renderCart();
    openModal('cart-modal');
  });
}

function renderStoreMore(products) {
  const section = document.getElementById('store-more-section');
  const grid = document.getElementById('store-more-grid');
  const others = products.filter((p) => p.id !== currentProduct.id);
  if (!others.length) {
    section.style.display = 'none';
    return;
  }

  document.getElementById('store-more-name').textContent = currentProduct.merchant?.businessName || 'Toko Ini';
  section.style.display = 'block';
  grid.innerHTML = others
    .map((p) => {
      const url = `./product.html?id=${encodeURIComponent(p.id)}`;
      const resolved = resolveProductImageUrl(p.imageUrl, WEB_BASE);
      const media = resolved
        ? `<div class="product-card__image"><img src="${escapeHtml(resolved)}" alt="${escapeHtml(p.name)}" loading="lazy" data-fallback-icon="package" /></div>`
        : `<div class="product-card__image">${icon('package')}</div>`;
      return `
      <div class="card product-card">
        <a href="${url}" class="product-card__link">${media}</a>
        <div class="product-card__body">
          <a href="${url}" class="product-card__link"><div class="product-card__name">${escapeHtml(p.name)}</div></a>
          <div class="product-card__price-row">
            <div class="product-card__price">${formatCurrency(p.price)}</div>
            ${formatStockPill(p)}
          </div>
          <div class="product-card__footer">
            <a href="${url}" class="btn btn--outline btn--sm">Detail</a>
            <button class="btn btn--primary btn--sm" data-add-more="${escapeHtml(p.id)}" ${p.stock <= 0 || !p.purchasable ? 'disabled' : ''}>
              ${!p.purchasable ? 'Tidak tersedia' : p.stock <= 0 ? 'Habis' : '+ Keranjang'}
            </button>
          </div>
        </div>
      </div>`;
    })
    .join('');

  attachImageFallbacks(grid);
  grid.querySelectorAll('[data-add-more]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const p = others.find((x) => x.id === btn.dataset.addMore);
      if (!p) return;
      if (!addProductToCart(p, 1)) return;
      showToast(`${p.name} ditambahkan`, 'success');
    });
  });
}

async function loadProduct() {
  if (!productId) {
    renderEmpty('Produk tidak ditemukan. Pilih produk dari etalase.');
    return;
  }

  try {
    const { data } = await productsApi.get(productId);
    renderProduct(data);

    try {
      const { data: siblings } = await productsApi.list({ merchantId: data.merchantId, limit: 8 });
      renderStoreMore(siblings || []);
    } catch {
      document.getElementById('store-more-section').style.display = 'none';
    }
  } catch (err) {
    renderEmpty(err.status === 404 ? 'Produk tidak ditemukan atau sudah dihapus.' : `Gagal memuat produk: ${err.message}`);
  }
}

loadProduct();
