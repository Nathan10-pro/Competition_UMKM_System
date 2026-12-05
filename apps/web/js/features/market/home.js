import { renderNavbar } from '../../components/navbar.js';
import { productsApi } from '../../lib/api.js';
import { formatCurrency } from '../../lib/auth.js';
import { icon } from '../../components/icons.js';

renderNavbar('index');

async function load() {
  try {
    const { data: products } = await productsApi.list({ limit: 8 });

    // Stats (approx from products)
    const merchants = new Set(products.map((p) => p.merchantId));
    document.getElementById('stat-products').textContent = products.length >= 8 ? '15+' : products.length;
    document.getElementById('stat-merchants').textContent = merchants.size >= 5 ? '6+' : merchants.size;
    document.getElementById('stat-orders').textContent = '12+';

    const grid = document.getElementById('featured-products');
    if (!products.length) {
      grid.innerHTML = '<div class="empty">Belum ada produk</div>';
      return;
    }

    grid.innerHTML = products
      .slice(0, 8)
      .map(
        (p) => `
      <a href="/market.html" class="card product-card card--clickable">
        <div class="product-card__image">${icon('package')}</div>
        <div class="product-card__body">
          <div class="product-card__name">${escapeHtml(p.name)}</div>
          <div class="product-card__merchant">${escapeHtml(p.merchant?.businessName || 'UMKM')} · ${escapeHtml(p.merchant?.city || '')}</div>
          <div class="product-card__price">${formatCurrency(p.price)}</div>
        </div>
      </a>
    `
      )
      .join('');
  } catch (err) {
    document.getElementById('featured-products').innerHTML =
      `<div class="empty">Gagal memuat: ${err.message}<br/><small>Pastikan API berjalan di :4000</small></div>`;
  }
}

function escapeHtml(s) {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

load();
