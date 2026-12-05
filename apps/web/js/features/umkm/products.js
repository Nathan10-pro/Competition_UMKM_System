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
  el.innerHTML = myProducts
    .filter((p) => p.stock > 0)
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
      <strong style="font-size:0.875rem">${formatCurrency(i.price * i.quantity)}</strong>
    </div>
  `
    )
    .join('');

  document.getElementById('pos-total-value').textContent = formatCurrency(total);
  totalEl.style.display = 'flex';
  btn.style.display = 'block';
}

document.getElementById('btn-pos-checkout').addEventListener('click', async () => {
  if (!posCart.length) return;
  try {
    await ordersApi.create({
      items: posCart.map((i) => ({ productId: i.productId, quantity: i.quantity })),
      note: 'Kasir Mini',
      customerName: 'Walk-in',
    });
    posCart = [];
    renderPosCart();
    showToast('Transaksi berhasil!', 'success');
    loadProducts();
  } catch (err) {
    showToast(err.message || 'Gagal proses', 'error');
  }
});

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
