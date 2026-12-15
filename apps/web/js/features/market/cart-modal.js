import { ordersApi } from '../../lib/api.js';
import { formatCurrency, getRole, isLoggedIn } from '../../lib/auth.js';
import { icon } from '../../components/icons.js';
import { showToast, openModal, closeModal, setupModalClose } from '../../components/ui.js';
import { openQrisPaymentModal } from '../../components/qris-modal.js';
import { escapeHtml } from '../../lib/stock-ui.js';
import { getCart, updateQty, clearCart, removeCartItems, cartCount, cartTotal } from './cart.js';

/**
 * Shared cart modal wiring for market.html, product.html, and store.html.
 */
export function setupCartModal({ onCheckoutSuccess } = {}) {
  setupModalClose();

  const cartIcon = document.getElementById('cart-icon');
  const closeIcon = document.getElementById('cart-close-icon');
  if (cartIcon) cartIcon.innerHTML = icon('cart');
  if (closeIcon) closeIcon.innerHTML = icon('x');

  let selectedPaymentMethod = 'qris';

  function updateCartBadge() {
    const badge = document.getElementById('cart-count');
    if (badge) badge.textContent = cartCount();
  }

  function syncCheckoutButtonLabel() {
    const btn = document.getElementById('btn-checkout');
    if (!btn) return;
    btn.textContent = selectedPaymentMethod === 'qris' ? 'Bayar dengan QRIS' : 'Buat Pesanan (Tunai)';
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
          <button type="button" class="btn btn--ghost btn--sm" data-qty="${escapeHtml(item.productId)}" data-delta="1" aria-label="Tambah jumlah" ${!Number.isSafeInteger(Number(item.stock)) || item.quantity >= Number(item.stock) ? 'disabled' : ''}>${icon('plus')}</button>
        </div>
        <strong style="font-size:0.875rem;min-width:80px;text-align:right">${formatCurrency(item.price * item.quantity)}</strong>
      </div>
    `
        )
        .join('') +
      `<div class="cart-total"><span>Total</span><span>${formatCurrency(cartTotal())}</span></div>
       <div class="pos-payment-box">
         <label class="form-label">Metode Pembayaran</label>
         <div class="payment-method-group" role="group" aria-label="Pilih Metode Pembayaran">
           <button type="button" class="payment-option ${selectedPaymentMethod === 'qris' ? 'is-selected' : ''}" data-cart-pay="qris" aria-pressed="${selectedPaymentMethod === 'qris'}">
             <div class="payment-option__title">QRIS Dynamic</div>
             <div class="payment-option__sub">Otomatis · berlaku 5 menit</div>
           </button>
           <button type="button" class="payment-option ${selectedPaymentMethod === 'cash' ? 'is-selected' : ''}" data-cart-pay="cash" aria-pressed="${selectedPaymentMethod === 'cash'}">
             <div class="payment-option__title">Tunai / COD</div>
             <div class="payment-option__sub">Bayar saat serah terima</div>
           </button>
         </div>
       </div>`;

    footer.style.display = 'flex';
    syncCheckoutButtonLabel();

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

    body.querySelectorAll('[data-cart-pay]').forEach((btn) => {
      btn.addEventListener('click', () => {
        selectedPaymentMethod = btn.dataset.cartPay || 'qris';
        renderCart();
      });
    });
  }

  document.getElementById('btn-cart')?.addEventListener('click', () => {
    renderCart();
    openModal('cart-modal');
  });

  document.getElementById('btn-checkout')?.addEventListener('click', async () => {
    const checkoutButton = document.getElementById('btn-checkout');
    if (checkoutButton.disabled) return;
    if (!isLoggedIn()) {
      showToast('Silakan masuk terlebih dahulu', 'error');
      setTimeout(() => (window.location.href = './login.html'), 800);
      return;
    }
    if (getRole() !== 'buyer') {
      showToast('Hanya pembeli yang dapat membuat pesanan marketplace', 'error');
      return;
    }

    const cart = getCart();
    if (!cart.length) return;

    checkoutButton.disabled = true;
    if (cart.some((item) => !item.merchantId)) {
      showToast('Keranjang lama perlu diperbarui. Hapus item lalu tambahkan kembali dari etalase.', 'error');
      checkoutButton.disabled = false;
      return;
    }

    const groups = new Map();
    for (const item of cart) {
      const group = groups.get(item.merchantId) || [];
      group.push(item);
      groups.set(item.merchantId, group);
    }

    const createdOrders = [];
    const completedProductIds = [];
    for (const items of groups.values()) {
      try {
        const { data: order } = await ordersApi.create({
          items: items.map((item) => ({ productId: item.productId, quantity: item.quantity })),
          note: '',
        });
        createdOrders.push(order);
        completedProductIds.push(...items.map((item) => item.productId));
      } catch (err) {
        if (!createdOrders.length) {
          showToast(err.message || 'Gagal checkout', 'error');
          checkoutButton.disabled = false;
          return;
        }

        removeCartItems(completedProductIds);
        updateCartBadge();
        closeModal('cart-modal');
        if (onCheckoutSuccess) await onCheckoutSuccess();
        window.location.href = './orders.html?checkout=partial';
        return;
      }
    }

    clearCart();
    updateCartBadge();
    closeModal('cart-modal');
    if (onCheckoutSuccess) await onCheckoutSuccess();
    window.location.href = createdOrders.length === 1
      ? `./orders.html?order=${encodeURIComponent(createdOrders[0].id)}`
      : './orders.html?checkout=split';
  });

  updateCartBadge();
  return { updateCartBadge, renderCart };
}
