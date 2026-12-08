import { ordersApi } from '../../lib/api.js';
import { formatCurrency, isLoggedIn } from '../../lib/auth.js';
import { icon } from '../../components/icons.js';
import { showToast, openModal, closeModal, setupModalClose } from '../../components/ui.js';
import { escapeHtml } from '../../lib/stock-ui.js';
import { getCart, updateQty, clearCart, cartCount, cartTotal } from './cart.js';

/**
 * Shared cart modal wiring for product.html and store.html.
 * Expects the same element IDs as market.html.
 */
export function setupCartModal({ onCheckoutSuccess } = {}) {
  setupModalClose();

  const cartIcon = document.getElementById('cart-icon');
  const closeIcon = document.getElementById('cart-close-icon');
  if (cartIcon) cartIcon.innerHTML = icon('cart');
  if (closeIcon) closeIcon.innerHTML = icon('x');

  function updateCartBadge() {
    const badge = document.getElementById('cart-count');
    if (badge) badge.textContent = cartCount();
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

  document.getElementById('btn-cart')?.addEventListener('click', () => {
    renderCart();
    openModal('cart-modal');
  });

  document.getElementById('btn-checkout')?.addEventListener('click', async () => {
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
      if (onCheckoutSuccess) await onCheckoutSuccess();
    } catch (err) {
      showToast(err.message || 'Gagal checkout', 'error');
    }
  });

  updateCartBadge();
  return { updateCartBadge, renderCart };
}
