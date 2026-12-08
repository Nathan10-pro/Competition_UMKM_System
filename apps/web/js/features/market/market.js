import { renderNavbar } from '../../components/navbar.js';
import { productsApi, ordersApi } from '../../lib/api.js';
import { formatCurrency, isLoggedIn } from '../../lib/auth.js';
import { icon } from '../../components/icons.js';
import { showToast, openModal, closeModal, setupModalClose } from '../../components/ui.js';
import { normalizeCategory } from '../../lib/categories.js';
import { escapeHtml } from '../../lib/stock-ui.js';
import { renderProductCard, attachCardImageFallbacks } from '../../components/product-card.js';
import {
  getCart,
  addToCart,
  updateQty,
  clearCart,
  cartCount,
  cartTotal,
} from './cart.js';

const WEB_BASE = new URL('../../../', import.meta.url);

const legacyProductId = new URLSearchParams(window.location.search).get('product');
if (legacyProductId) {
  window.location.replace(`./product.html?id=${encodeURIComponent(legacyProductId)}`);
}

renderNavbar('market');
setupModalClose();

document.getElementById('cart-icon').innerHTML = icon('cart');
document.getElementById('cart-close-icon').innerHTML = icon('x');

let allProducts = [];

function updateCartBadge() {
  document.getElementById('cart-count').textContent = cartCount();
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
        <button type="button" class="btn btn--ghost btn--sm" data-qty="${escapeHtml(item.productId)}" data-delta="-1" aria-label="Kurangi jumlah">${icon('minus')}</button>
        <span>${item.quantity}</span>
        <button type="button" class="btn btn--ghost btn--sm" data-qty="${escapeHtml(item.productId)}" data-delta="1" aria-label="Tambah jumlah">${icon('plus')}</button>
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

function renderProducts(products) {
  const grid = document.getElementById('product-list');
  if (!products.length) {
    grid.innerHTML = '<div class="empty">Tidak ada produk ditemukan</div>';
    return;
  }

  grid.innerHTML = products
    .map((p) =>
      renderProductCard(p, {
        webBase: WEB_BASE,
        mode: 'market',
        showMerchant: true,
        addAttr: 'data-add',
      })
    )
    .join('');

  attachCardImageFallbacks(grid);

  grid.querySelectorAll('[data-add]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const product = allProducts.find((p) => p.id === btn.dataset.add);
      if (product) {
        addToCart(product);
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
    filtered = filtered.filter((p) => normalizeCategory(p.category) === cat);
  }
  renderProducts(filtered);
}

async function load() {
  try {
    const { data } = await productsApi.list({ limit: 50 });
    allProducts = data;
    renderProducts(allProducts);
  } catch (err) {
    document.getElementById('product-list').innerHTML =
      `<div class="empty">Gagal memuat: ${escapeHtml(err.message)}</div>`;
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
    setTimeout(() => (window.location.href = './login.html'), 800);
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
