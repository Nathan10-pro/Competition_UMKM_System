import { renderNavbar } from '../../components/navbar.js';
import { productsApi, ordersApi } from '../../lib/api.js';
import { formatCurrency, isLoggedIn } from '../../lib/auth.js';
import { icon } from '../../components/icons.js';
import { showToast, openModal, closeModal, setupModalClose } from '../../components/ui.js';
import { resolveProductImageUrl } from '../../lib/sample-images.js';
import { escapeHtml, formatStockPill } from '../../lib/stock-ui.js';

const legacyProductId = new URLSearchParams(window.location.search).get('product');
if (legacyProductId) {
  window.location.replace(`./product.html?id=${encodeURIComponent(legacyProductId)}`);
}

const WEB_BASE = new URL('../../../', import.meta.url);
import {
  getCart,
  addToCart,
  updateQty,
  clearCart,
  cartCount,
  cartTotal,
} from './cart.js';

renderNavbar('market');
setupModalClose();

document.getElementById('cart-icon').innerHTML = icon('cart');
document.getElementById('cart-close-icon').innerHTML = icon('x');

let allProducts = [];
const categoryFromUrl = new URLSearchParams(window.location.search).get('category') || '';
const queryFromUrl = new URLSearchParams(window.location.search).get('q') || '';
const searchInput = document.getElementById('search-input');
searchInput.value = queryFromUrl;
const categoryFilter = document.getElementById('filter-category');
if (Array.from(categoryFilter.options).some((option) => option.value === categoryFromUrl)) {
  categoryFilter.value = categoryFromUrl;
}

function updateCartBadge() {
  const count = cartCount();
  document.getElementById('cart-count').textContent = count;
  document.querySelectorAll('[data-navbar-cart-count]').forEach((badge) => {
    badge.textContent = count;
  });
}

function renderCart() {
  const cart = getCart();
  const body = document.getElementById('cart-body');
  const footer = document.getElementById('cart-footer');

  if (!cart.length) {
    body.innerHTML = '<div class="empty">Keranjang kosong</div>';
    footer.style.display = 'none';
    return;
  }

  body.innerHTML =
    cart
      .map(
        (item) => `
    <div class="cart-item">
      <div class="cart-item__info">
        <div class="cart-item__name">${escapeHtml(item.name)}</div>
        <div class="cart-item__meta">${formatCurrency(item.price)} × ${item.quantity}</div>
      </div>
      <div class="cart-item__qty">
        <button class="btn btn--ghost btn--sm" data-qty="${item.productId}" data-delta="-1">${icon('minus')}</button>
        <span>${item.quantity}</span>
        <button class="btn btn--ghost btn--sm" data-qty="${item.productId}" data-delta="1" ${!Number.isSafeInteger(Number(item.stock)) || item.quantity >= Number(item.stock) ? 'disabled' : ''}>${icon('plus')}</button>
      </div>
      <strong style="font-size:0.875rem;min-width:80px;text-align:right">${formatCurrency(item.price * item.quantity)}</strong>
    </div>
  `
      )
      .join('') +
    `<div class="cart-total"><span>Total</span><span>${formatCurrency(cartTotal())}</span></div>`;

  footer.style.display = 'flex';

  body.querySelectorAll('[data-qty]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.qty;
      const delta = Number(btn.dataset.delta);
      const item = getCart().find((i) => i.productId === id);
      if (item) {
        updateQty(id, item.quantity + delta);
        updateCartBadge();
        renderCart();
      }
    });
  });
}

function renderProductImage(p) {
  const resolved = resolveProductImageUrl(p.imageUrl, WEB_BASE);
  if (!resolved) {
    return `<div class="product-card__image">${icon('package')}</div>`;
  }
  return `
    <div class="product-card__image">
      <img src="${escapeHtml(resolved)}" alt="${escapeHtml(p.name)}" loading="lazy" data-fallback-icon="package" />
    </div>
  `;
}

function attachImageFallbacks(container) {
  container.querySelectorAll('img[data-fallback-icon]').forEach((img) => {
    img.addEventListener('error', () => {
      const parent = img.parentElement;
      if (parent) {
        parent.innerHTML = icon(img.dataset.fallbackIcon || 'package');
      }
    });
  });
}

function renderProducts(products) {
  const grid = document.getElementById('product-list');
  if (!products.length) {
    grid.innerHTML = '<div class="empty">Tidak ada produk ditemukan</div>';
    return;
  }

  grid.innerHTML = products
    .map((p) => {
      const detailUrl = `./product.html?id=${encodeURIComponent(p.id)}`;
      const merchantLabel = `${escapeHtml(p.merchant?.businessName || '')} · ${escapeHtml(p.merchant?.city || '')}`;
      const merchantHtml = p.merchant?.id
        ? `<a href="./store.html?id=${encodeURIComponent(p.merchant.id)}" class="product-card__store-link">${merchantLabel}</a>`
        : merchantLabel;
      return `
    <div class="card product-card">
      <a href="${detailUrl}" class="product-card__link">${renderProductImage(p)}</a>
      <div class="product-card__body">
        <a href="${detailUrl}" class="product-card__link"><div class="product-card__name">${escapeHtml(p.name)}</div></a>
        <div class="product-card__merchant">${merchantHtml}</div>
        <div class="product-card__price-row">
          <div class="product-card__price">${formatCurrency(p.price)}</div>
          ${formatStockPill(p)}
        </div>
        <div class="product-card__footer">
          <a href="${detailUrl}" class="btn btn--outline btn--sm">Detail</a>
          <button class="btn btn--primary btn--sm" data-add="${escapeHtml(p.id)}" ${p.stock <= 0 || !p.purchasable ? 'disabled' : ''}>
            ${!p.purchasable ? 'Tidak tersedia' : p.stock <= 0 ? 'Habis' : '+ Keranjang'}
          </button>
        </div>
      </div>
    </div>
  `;
    })
    .join('');

  attachImageFallbacks(grid);

  grid.querySelectorAll('[data-add]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const product = allProducts.find((p) => p.id === btn.dataset.add);
      if (product) {
        if (!addToCart(product)) {
          showToast(`Stok ${product.name} tidak mencukupi untuk jumlah di keranjang.`, 'error');
          return;
        }
        updateCartBadge();
        showToast(`${product.name} ditambahkan`, 'success');
      }
    });
  });
}

function filterProducts() {
  const q = document.getElementById('search-input').value.toLowerCase();
  const cat = document.getElementById('filter-category').value;
  let filtered = allProducts;
  if (q) {
    filtered = filtered.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.merchant?.businessName?.toLowerCase().includes(q)
    );
  }
  if (cat) {
    filtered = filtered.filter((p) => p.category === cat);
  }
  renderProducts(filtered);
}

async function load() {
  try {
    const { data } = await productsApi.list({ limit: 50 });
    allProducts = data;
    filterProducts();
  } catch (err) {
    document.getElementById('product-list').innerHTML =
      `<div class="empty">Gagal memuat: ${err.message}</div>`;
  }
  updateCartBadge();
}

document.getElementById('btn-cart').addEventListener('click', () => {
  renderCart();
  openModal('cart-modal');
});

document.getElementById('search-input').addEventListener('input', filterProducts);
document.getElementById('filter-category').addEventListener('change', filterProducts);

document.getElementById('btn-checkout').addEventListener('click', async () => {
  if (!isLoggedIn()) {
    showToast('Silakan masuk terlebih dahulu', 'error');
    setTimeout(() => (window.location.href = '/login.html'), 800);
    return;
  }

  const cart = getCart();
  if (!cart.length) return;

  try {
    await ordersApi.create({
      items: cart.map((i) => ({ productId: i.productId, quantity: i.quantity })),
      note: '',
    });
    clearCart();
    updateCartBadge();
    closeModal('cart-modal');
    showToast('Pesanan berhasil dibuat!', 'success');
    await load();
  } catch (err) {
    showToast(err.message || 'Gagal checkout', 'error');
  }
});

load();

if (window.location.hash === '#cart') {
  renderCart();
  openModal('cart-modal');
}
