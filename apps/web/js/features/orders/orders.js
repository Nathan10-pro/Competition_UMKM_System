import { renderNavbar } from '../../components/navbar.js';
import { ordersApi } from '../../lib/api.js';
import { requireAuth, formatCurrency } from '../../lib/auth.js';
import { showToast } from '../../components/ui.js';

if (!requireAuth(['buyer'])) {
  // Redirect is handled by requireAuth.
} else {
  renderNavbar('orders');
  document.getElementById('btn-refresh-orders').addEventListener('click', loadOrders);
  const checkoutResult = new URLSearchParams(window.location.search).get('checkout');
  if (checkoutResult === 'split') {
    showToast('Checkout berhasil dibuat menjadi pesanan terpisah untuk tiap penjual.', 'success');
  } else if (checkoutResult === 'partial') {
    showToast('Sebagian pesanan berhasil dibuat. Item yang belum berhasil tetap ada di keranjang.', 'error');
  }
  loadOrders();
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatDate(value) {
  if (!value) return '—';
  return new Date(value).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' });
}

function paymentLabel(order) {
  if (order.paymentStatus === 'paid') return 'Dikonfirmasi penjual';
  if (order.paymentStatus === 'expired') return 'Kedaluwarsa';
  if (order.paymentStatus === 'cancelled') return 'Dibatalkan';
  return 'Menunggu pembayaran';
}

function bankDetails(order) {
  const details = order.paymentDetails;
  if (!details) {
    return '<p class="text-muted">Detail pembayaran pesanan lama ini tidak tersedia. Batalkan pesanan lalu checkout ulang agar sistem menyiapkan rekening penjual yang benar.</p>';
  }
  const phone = String(details.whatsappNumber || '').replace(/\D/g, '');
  const message = `Halo ${details.businessName}, saya akan membayar pesanan #${order.id} sebesar ${formatCurrency(order.total)}. Setelah transfer saya lampirkan bukti di chat ini.`;
  const contactAction = phone
    ? `<a class="btn btn--primary btn--sm mt-3" href="${escapeHtml(`https://wa.me/${phone}?text=${encodeURIComponent(message)}`)}" target="_blank" rel="noopener noreferrer">Hubungi penjual via WhatsApp</a>`
    : '<p class="text-muted mt-2">Kontak WhatsApp penjual belum tersedia.</p>';
  return `
    <div class="card" style="padding:16px;margin-top:12px">
      <strong>Transfer tepat ${formatCurrency(order.total)} ke rekening ${escapeHtml(details.businessName)}:</strong>
      <p class="mt-2">${escapeHtml(details.bankName)} · ${escapeHtml(details.accountName)}</p>
      <p class="font-semibold">${escapeHtml(details.accountNumber)}</p>
      <p class="text-muted mt-2">Batas pembayaran: ${formatDate(order.expiresAt)}</p>
      <p class="text-muted mt-2">Setelah transfer, kirim bukti secara manual ke penjual lewat WhatsApp. Pastikan dana sudah benar sebelum penjual mengonfirmasi.</p>
      ${contactAction}
    </div>
  `;
}

function renderOrders(orders) {
  const container = document.getElementById('buyer-orders');
  if (!orders.length) {
    container.innerHTML = '<div class="empty">Belum ada pesanan. Pilih produk dari Etalase untuk mulai berbelanja.</div>';
    return;
  }

  const selectedOrderId = new URLSearchParams(window.location.search).get('order');
  container.innerHTML = orders
    .map((order) => {
      const status = paymentLabel(order);
      const items = (order.items || [])
        .map(
          (item) =>
            `<li>${escapeHtml(item.name)} × ${item.quantity} <span class="text-muted">· ${formatCurrency(item.subtotal)}</span></li>`
        )
        .join('');
      const canPay =
        order.paymentStatus === 'pending' &&
        order.status === 'pending' &&
        Date.parse(order.expiresAt || '') > Date.now();
      const cancelButton = canPay
        ? `<button class="btn btn--outline btn--sm" type="button" data-cancel-order="${escapeHtml(order.id)}">Batalkan pesanan</button>`
        : '';
      const instructions = canPay ? bankDetails(order) : '';

      return `
        <article class="card" style="padding:20px;${order.id === selectedOrderId ? 'border-color:var(--forest);box-shadow:0 0 0 2px var(--forest)' : ''}">
          <div class="flex items-center justify-between gap-3" style="flex-wrap:wrap">
            <div>
              <h2 class="font-semibold">Pesanan #${escapeHtml(order.id)}</h2>
              <p class="text-muted" style="font-size:0.85rem">Dibuat ${formatDate(order.createdAt)}</p>
            </div>
            <span class="badge ${order.paymentStatus === 'paid' ? 'badge--success' : order.paymentStatus === 'pending' ? 'badge--warning' : 'badge--neutral'}">${escapeHtml(status)}</span>
          </div>
          <ul class="mt-4" style="padding-left:20px;line-height:1.8">${items}</ul>
          <div class="flex items-center justify-between mt-3">
            <span class="text-muted">Total</span><strong>${formatCurrency(order.total)}</strong>
          </div>
          ${instructions}
          <div class="flex justify-between items-center mt-4" style="gap:10px;flex-wrap:wrap">
            <span class="text-muted" style="font-size:0.85rem">
              ${order.paymentStatus === 'paid' ? `Dikonfirmasi penjual ${formatDate(order.paidAt)}` : canPay ? `Batas pembayaran ${formatDate(order.expiresAt)}` : ''}
            </span>
            ${cancelButton}
          </div>
        </article>
      `;
    })
    .join('');

  container.querySelectorAll('[data-cancel-order]').forEach((button) => {
    button.addEventListener('click', () => handleCancelOrder(button));
  });
}

async function loadOrders() {
  const container = document.getElementById('buyer-orders');
  container.innerHTML = '<div class="empty">Memuat pesanan…</div>';
  try {
    const { data: orders } = await ordersApi.list();
    renderOrders(orders || []);
  } catch (error) {
    container.innerHTML = `<div class="empty">Gagal memuat pesanan: ${escapeHtml(error.message)}</div>`;
  }
}

async function handleCancelOrder(button) {
  if (!window.confirm('Batalkan pesanan ini? Stok yang direservasi akan dilepas.')) return;
  button.disabled = true;
  try {
    await ordersApi.updateStatus(button.dataset.cancelOrder, 'cancelled', 'Dibatalkan oleh pembeli');
    showToast('Pesanan dibatalkan', 'success');
    await loadOrders();
  } catch (error) {
    showToast(error.message || 'Gagal membatalkan pesanan', 'error');
    button.disabled = false;
  }
}
