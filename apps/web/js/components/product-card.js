import { icon } from './icons.js';
import { formatCurrency } from '../lib/auth.js';
import { resolveProductImageUrl } from '../lib/sample-images.js';
import { normalizeCategory } from '../lib/categories.js';
import { escapeHtml, formatStockPill } from '../lib/stock-ui.js';

function renderMedia(product, webBase) {
  const resolved = resolveProductImageUrl(product.imageUrl, webBase);
  if (!resolved) {
    return `<div class="product-card__image">${icon('package')}</div>`;
  }
  return `
    <div class="product-card__image">
      <img src="${escapeHtml(resolved)}" alt="${escapeHtml(product.name)}" width="400" height="300" loading="lazy" data-fallback-icon="package" />
    </div>
  `;
}

export function attachCardImageFallbacks(container) {
  if (!container) return;
  container.querySelectorAll('img[data-fallback-icon]').forEach((img) => {
    img.addEventListener('error', () => {
      const parent = img.parentElement;
      if (parent) parent.innerHTML = icon(img.dataset.fallbackIcon || 'package');
    });
  });
}

export function renderProductCard(
  product,
  {
    webBase,
    mode = 'market',
    showMerchant = true,
    addAttr = 'data-add',
    preview = false,
  } = {}
) {
  const productUrl = new URL(`product.html?id=${encodeURIComponent(product.id)}`, webBase).pathname + `?id=${encodeURIComponent(product.id)}`;
  const storeUrl = product.merchant?.id
    ? `${new URL('store.html', webBase).pathname}?id=${encodeURIComponent(product.merchant.id)}`
    : '';
  const category = normalizeCategory(product.category);
  const verifiedBadge =
    !preview && product.merchant?.verified
      ? `<span class="badge badge--primary">${icon('shieldCheck')} Terverifikasi</span>`
      : '';
  const previewBadge = preview ? '<span class="badge badge--preview">Contoh</span>' : '';

  const mediaHtml = preview
    ? renderMedia(product, webBase)
    : `<a href="${productUrl}" class="product-card__link">${renderMedia(product, webBase)}</a>`;
  const titleHtml = preview
    ? `<h3 class="product-card__name">${escapeHtml(product.name)}</h3>`
    : `<a href="${productUrl}" class="product-card__link"><h3 class="product-card__name">${escapeHtml(product.name)}</h3></a>`;

  let merchantHtml = '';
  if (showMerchant && product.merchant) {
    const label = `${escapeHtml(product.merchant.businessName || 'UMKM Mitra')} · ${escapeHtml(product.merchant.city || 'Indonesia')}`;
    const inner =
      !preview && storeUrl
        ? `<a href="${storeUrl}" class="product-card__store-link">${label}</a>`
        : label;
    merchantHtml = `<div class="product-card__merchant">${icon('mapPin')} <span>${inner}</span></div>`;
  }

  let footerActions = '';
  let footerClass = 'product-card__footer';
  if (preview) {
    footerActions = '<span class="home-product-action">Pratinjau katalog</span>';
    footerClass = 'product-card__footer product-card__footer--single';
  } else if (mode === 'home') {
    footerActions = `<a href="${productUrl}" class="btn btn--outline w-full">Lihat Produk</a>`;
    footerClass = 'product-card__footer product-card__footer--single';
  } else {
    footerActions = `
      <a href="${productUrl}" class="btn btn--outline">Detail</a>
      <button type="button" class="btn btn--primary" ${addAttr}="${escapeHtml(product.id)}" ${product.stock <= 0 ? 'disabled' : ''}>
        ${product.stock <= 0 ? 'Stok Habis' : '+ Keranjang'}
      </button>
    `;
  }

  return `
    <article class="card product-card">
      ${mediaHtml}
      <div class="product-card__body">
        <div class="product-card__meta">
          <span class="badge badge--neutral">${escapeHtml(category)}</span>
          ${previewBadge}
          ${verifiedBadge}
        </div>
        ${titleHtml}
        ${merchantHtml}
        <div class="product-card__price-row">
          <div class="product-card__price">${formatCurrency(product.price)}</div>
          ${formatStockPill(product)}
        </div>
        <div class="${footerClass}">
          ${footerActions}
        </div>
      </div>
    </article>
  `;
}
