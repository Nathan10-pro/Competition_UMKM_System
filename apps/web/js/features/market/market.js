import { renderNavbar } from '../../components/navbar.js';
import { productsApi } from '../../lib/api.js';
import { showToast } from '../../components/ui.js';
import { normalizeCategory } from '../../lib/categories.js';
import { escapeHtml } from '../../lib/stock-ui.js';
import { renderProductCard, attachCardImageFallbacks } from '../../components/product-card.js';
import { addToCart } from './cart.js';
import { setupCartModal } from './cart-modal.js';

const WEB_BASE = new URL('../../../', import.meta.url);

const legacyProductId = new URLSearchParams(window.location.search).get('product');
if (legacyProductId) {
  window.location.replace(`./product.html?id=${encodeURIComponent(legacyProductId)}`);
}

renderNavbar('market');

let allProducts = [];

const cartUi = setupCartModal({
  onCheckoutSuccess: () => load(),
});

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
        if (!addToCart(product)) {
          showToast(`Stok ${product.name} tidak mencukupi untuk jumlah di keranjang.`, 'error');
          return;
        }
        cartUi.updateCartBadge();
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
  cartUi.updateCartBadge();
}

document.getElementById('search-input').addEventListener('input', filterProducts);
document.getElementById('filter-category').addEventListener('change', filterProducts);

load();
