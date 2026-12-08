import { renderNavbar } from '../../components/navbar.js';
import { productsApi, ordersApi } from '../../lib/api.js';
import { requireAuth, formatCurrency, getUser } from '../../lib/auth.js';
import { showToast, openModal, closeModal, setupModalClose } from '../../components/ui.js';
import { icon } from '../../components/icons.js';

if (!requireAuth(['merchant'])) throw new Error('auth required');

renderNavbar('umkm');
setupModalClose();

let myProducts = [];
let posCart = [];

// Tabs
document.querySelectorAll('.hub-tab').forEach((tab) => {
  tab.addEventListener('click', () => {
    document.querySelectorAll('.hub-tab').forEach((t) => t.classList.remove('is-active'));
    document.querySelectorAll('.hub-panel').forEach((p) => p.classList.remove('is-active'));
    tab.classList.add('is-active');
    document.getElementById(`panel-${tab.dataset.tab}`).classList.add('is-active');

    if (tab.dataset.tab === 'pos') renderPosProducts();
  });
});

// ─── Katalog ───────────────────────────────────────────────────────
async function loadProducts() {
  try {
    const user = getUser();
    const { data } = await productsApi.list({ merchantId: user.id, limit: 100 });
    myProducts = data;
    renderTable();
    renderPosProducts();
  } catch (err) {
    document.getElementById('product-table-body').innerHTML =
      `<tr><td colspan="6" class="text-center text-muted">${err.message}</td></tr>`;
  }
}

function renderTable() {
  const tbody = document.getElementById('product-table-body');
  if (!myProducts.length) {
    tbody.innerHTML = '<tr><td colspan="6" class="text-center text-muted">Belum ada produk. Tambah produk pertama Anda!</td></tr>';
    return;
  }

  tbody.innerHTML = myProducts
    .map(
      (p) => `
    <tr>
      <td class="font-medium">${escapeHtml(p.name)}</td>
      <td>${formatCurrency(p.price)}</td>
      <td>${p.stock}</td>
      <td>${formatCurrency(p.hpp || 0)}</td>
      <td><span class="badge badge--neutral">${escapeHtml(p.category)}</span></td>
      <td>
        <button class="btn btn--ghost btn--sm" data-edit="${p.id}">Edit</button>
        <button class="btn btn--ghost btn--sm" data-del="${p.id}" style="color:var(--color-danger)">Hapus</button>
      </td>
    </tr>
  `
    )
    .join('');

  tbody.querySelectorAll('[data-edit]').forEach((btn) => {
    btn.addEventListener('click', () => openEdit(btn.dataset.edit));
  });
  tbody.querySelectorAll('[data-del]').forEach((btn) => {
    btn.addEventListener('click', () => removeProduct(btn.dataset.del));
  });
}

document.getElementById('btn-add-product').addEventListener('click', () => {
  document.getElementById('product-modal-title').textContent = 'Tambah Produk';
  document.getElementById('product-id').value = '';
  document.getElementById('product-form').reset();
  openModal('product-modal');
});

function openEdit(id) {
  const p = myProducts.find((x) => x.id === id);
  if (!p) return;
  document.getElementById('product-modal-title').textContent = 'Edit Produk';
  document.getElementById('product-id').value = p.id;
  document.getElementById('pf-name').value = p.name;
  document.getElementById('pf-price').value = p.price;
  document.getElementById('pf-stock').value = p.stock;
  document.getElementById('pf-hpp').value = p.hpp || 0;
  document.getElementById('pf-category').value = p.category || 'Umum';
  document.getElementById('pf-desc').value = p.description || '';
  openModal('product-modal');
}

document.getElementById('btn-save-product').addEventListener('click', async () => {
  const id = document.getElementById('product-id').value;
  const body = {
    name: document.getElementById('pf-name').value.trim(),
    price: Number(document.getElementById('pf-price').value),
    stock: Number(document.getElementById('pf-stock').value),
    hpp: Number(document.getElementById('pf-hpp').value),
    category: document.getElementById('pf-category').value,
    description: document.getElementById('pf-desc').value.trim(),
  };

  try {
    if (id) {
      await productsApi.update(id, body);
      showToast('Produk diperbarui', 'success');
    } else {
      await productsApi.create(body);
      showToast('Produk ditambahkan', 'success');
    }
    closeModal('product-modal');
    loadProducts();
  } catch (err) {
    showToast(err.message || 'Gagal menyimpan', 'error');
  }
});

async function removeProduct(id) {
  if (!confirm('Hapus produk ini?')) return;
  try {
    await productsApi.remove(id);
    showToast('Produk dihapus', 'success');
    loadProducts();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

// ─── Kasir Mini ────────────────────────────────────────────────────
function renderPosProducts() {
  const el = document.getElementById('pos-products');
  const search = document.getElementById('pos-search').value.trim().toLowerCase();
  el.innerHTML = myProducts
    .filter((p) => p.stock > 0 && p.name.toLowerCase().includes(search))
    .map(
      (p) => `
    <div class="pos-product" data-pos-add="${p.id}">
      <div>
        <div class="font-medium" style="font-size:0.875rem">${escapeHtml(p.name)}</div>
        <div class="text-muted" style="font-size:0.75rem">${formatCurrency(p.price)} · stok ${p.stock}</div>
      </div>
      <button class="btn btn--primary btn--sm">${icon('plus')}</button>
    </div>
  `
    )
    .join('') || '<div class="empty">Tidak ada produk berstok</div>';

  el.querySelectorAll('[data-pos-add]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const p = myProducts.find((x) => x.id === btn.dataset.posAdd);
      if (!p) return;
      const existing = posCart.find((i) => i.productId === p.id);
      if (existing) {
        if (existing.quantity < p.stock) existing.quantity++;
      } else {
        posCart.push({ productId: p.id, name: p.name, price: p.price, quantity: 1 });
      }
      renderPosCart();
    });
  });
}

function renderPosCart() {
  const el = document.getElementById('pos-cart-items');
  const totalEl = document.getElementById('pos-total');
  const btn = document.getElementById('btn-pos-checkout');

  if (!posCart.length) {
    el.innerHTML = '<div class="empty" style="padding:24px">Belum ada item</div>';
    totalEl.style.display = 'none';
    document.getElementById('pos-checkout-fields').style.display = 'none';
    btn.style.display = 'none';
    return;
  }

  const total = posCart.reduce((s, i) => s + i.price * i.quantity, 0);
  el.innerHTML = posCart
    .map(
      (i) => `
    <div class="cart-item">
      <div class="cart-item__info">
        <div class="cart-item__name">${escapeHtml(i.name)}</div>
        <div class="cart-item__meta">${formatCurrency(i.price)} × ${i.quantity}</div>
      </div>
      <div class="cart-item__qty">
        <button type="button" class="btn btn--ghost btn--sm" data-pos-qty="${i.productId}" data-delta="-1" aria-label="Kurangi ${escapeHtml(i.name)}">${icon('minus')}</button>
        <span>${i.quantity}</span>
        <button type="button" class="btn btn--ghost btn--sm" data-pos-qty="${i.productId}" data-delta="1" aria-label="Tambah ${escapeHtml(i.name)}" ${i.quantity >= (myProducts.find((p) => p.id === i.productId)?.stock || 0) ? 'disabled' : ''}>${icon('plus')}</button>
        <button type="button" class="btn btn--ghost btn--sm" data-pos-remove="${i.productId}" aria-label="Hapus ${escapeHtml(i.name)}">Hapus</button>
      </div>
      <strong style="font-size:0.875rem">${formatCurrency(i.price * i.quantity)}</strong>
    </div>
  `
    )
    .join('');

  document.getElementById('pos-total-value').textContent = formatCurrency(total);
  totalEl.style.display = 'flex';
  document.getElementById('pos-checkout-fields').style.display = 'block';
  btn.style.display = 'block';

  el.querySelectorAll('[data-pos-qty]').forEach((control) => {
    control.addEventListener('click', () => {
      const item = posCart.find((entry) => entry.productId === control.dataset.posQty);
      const product = myProducts.find((entry) => entry.id === control.dataset.posQty);
      if (!item || !product) return;
      const next = item.quantity + Number(control.dataset.delta);
      if (next <= 0) posCart = posCart.filter((entry) => entry.productId !== item.productId);
      else if (next <= product.stock) item.quantity = next;
      renderPosCart();
    });
  });
  el.querySelectorAll('[data-pos-remove]').forEach((control) => {
    control.addEventListener('click', () => {
      posCart = posCart.filter((item) => item.productId !== control.dataset.posRemove);
      renderPosCart();
    });
  });
}

document.getElementById('btn-pos-checkout').addEventListener('click', async () => {
  if (!posCart.length) return;
  const paymentMethod = document.getElementById('pos-payment-method').value;
  if (
    paymentMethod === 'qris' &&
    !confirm('Pastikan pembayaran QRIS sudah diterima. Lanjutkan konfirmasi pembayaran?')
  ) {
    return;
  }

  const button = document.getElementById('btn-pos-checkout');
  button.disabled = true;
  try {
    const { data: order } = await ordersApi.createPos({
      items: posCart.map((i) => ({ productId: i.productId, quantity: i.quantity })),
      paymentMethod,
      customerName: document.getElementById('pos-customer-name').value.trim() || 'Walk-in',
      customerPhone: document.getElementById('pos-customer-phone').value.trim(),
    });
    posCart = [];
    renderPosCart();
    document.getElementById('pos-customer-name').value = 'Walk-in';
    document.getElementById('pos-customer-phone').value = '';
    document.getElementById('pos-payment-method').value = 'tunai';
    renderReceipt(order);
    showToast('Pembayaran dicatat dan stok diperbarui.', 'success');
    await loadProducts();
  } catch (err) {
    showToast(err.message || 'Gagal proses', 'error');
    if (err.status === 400 || err.status === 409) await loadProducts();
  } finally {
    button.disabled = false;
  }
});

document.getElementById('pos-search').addEventListener('input', renderPosProducts);
document.getElementById('pos-receipt').addEventListener('click', (event) => {
  if (event.target.closest('#pos-receipt-print')) window.print();
  if (event.target.closest('#pos-receipt-close')) {
    document.getElementById('pos-receipt').style.display = 'none';
  }
});

function renderReceipt(order) {
  const receipt = document.getElementById('pos-receipt');
  receipt.innerHTML = `
    <div class="pos-receipt__header">
      <div>
        <p class="page__kicker">KaryaLoka · Kasir Mini</p>
        <h2 class="font-semibold">Transaksi berhasil</h2>
        <p class="text-muted">${escapeHtml(order.id)} · ${new Date(order.paidAt).toLocaleString('id-ID')}</p>
      </div>
      <div class="pos-receipt__actions">
        <button type="button" class="btn btn--outline btn--sm" id="pos-receipt-print">Cetak struk</button>
        <button type="button" class="btn btn--ghost btn--sm" id="pos-receipt-close">Tutup</button>
      </div>
    </div>
    <p>Pelanggan: ${escapeHtml(order.customerName || 'Walk-in')}</p>
    <p>Pembayaran: ${order.paymentMethod === 'qris' ? 'QRIS (simulasi)' : 'Tunai'} · LUNAS</p>
    <div class="table-wrap mt-4">
      <table>
        <thead><tr><th>Produk</th><th>Jumlah</th><th>Subtotal</th></tr></thead>
        <tbody>
          ${order.items.map((item) => `
            <tr>
              <td>${escapeHtml(item.name)}</td>
              <td>${item.quantity}</td>
              <td>${formatCurrency(item.subtotal)}</td>
            </tr>
          `).join('')}
        </tbody>
        <tfoot><tr><th colspan="2">Total</th><th>${formatCurrency(order.total)}</th></tr></tfoot>
      </table>
    </div>
  `;
  receipt.style.display = 'block';
}

// ─── HPP Calculator ────────────────────────────────────────────────
document.getElementById('btn-calc-hpp').addEventListener('click', () => {
  const bahan = Number(document.getElementById('hpp-bahan').value) || 0;
  const tenaga = Number(document.getElementById('hpp-tenaga').value) || 0;
  const overhead = Number(document.getElementById('hpp-overhead').value) || 0;
  const unit = Number(document.getElementById('hpp-unit').value) || 1;
  const margin = Number(document.getElementById('hpp-margin').value) || 0;

  const totalCost = bahan + tenaga + overhead;
  const hpp = totalCost / unit;
  const sell = hpp * (1 + margin / 100);

  document.getElementById('hpp-value').textContent = formatCurrency(Math.round(hpp));
  document.getElementById('hpp-sell').textContent = formatCurrency(Math.round(sell));
  document.getElementById('hpp-result').style.display = 'block';
});

function escapeHtml(s) {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

loadProducts();
