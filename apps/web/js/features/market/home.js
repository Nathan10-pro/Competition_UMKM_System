import { renderNavbar } from '../../components/navbar.js';
import { productsApi } from '../../lib/api.js';
import { formatCurrency, getRole } from '../../lib/auth.js';
import { getSampleImageForCategory } from '../../lib/sample-images.js';
import { normalizeCategory } from '../../lib/categories.js';
import { renderProductCard, attachCardImageFallbacks } from '../../components/product-card.js';

const WEB_BASE = new URL('../../../', import.meta.url);

const role = getRole();
const roleDashboard =
  role === 'merchant'
    ? new URL('../../../umkm.html', import.meta.url).pathname
    : role === 'admin'
      ? new URL('../../../admin.html', import.meta.url).pathname
      : null;

if (roleDashboard) {
  window.location.replace(roleDashboard);
} else {
  renderNavbar('index');
}

const DEMO_PRODUCTS = [
  {
    id: 'prd_01',
    name: 'Keripik Singkong Rempah Nusantara',
    category: 'Kuliner',
    price: 22000,
    stock: 42,
    unit: 'pack',
    imageUrl: getSampleImageForCategory('Kuliner'),
    merchant: { businessName: 'Dapur Singkong Bu Siti', city: 'Yogyakarta' },
  },
  {
    id: 'prd_02',
    name: 'Nampan Anyaman Bambu Tali Natural',
    category: 'Kriya',
    price: 135000,
    stock: 18,
    unit: 'pcs',
    imageUrl: getSampleImageForCategory('Kriya'),
    merchant: { businessName: 'Anyaman Bambu Asri', city: 'Tasikmalaya' },
  },
  {
    id: 'prd_03',
    name: 'Syal Batik Tulis Pewarna Indigo',
    category: 'Fesyen',
    price: 185000,
    stock: 4,
    unit: 'pcs',
    imageUrl: getSampleImageForCategory('Fesyen'),
    merchant: { businessName: 'Batik Tulis Lestari', city: 'Solo' },
  },
  {
    id: 'prd_04',
    name: 'Madu Hutan Multiflora Panen Lestari',
    category: 'Agro',
    price: 98000,
    stock: 28,
    unit: 'botol',
    imageUrl: getSampleImageForCategory('Agro'),
    merchant: { businessName: 'Madu Hutan Nusantara', city: 'Lampung' },
  },
  {
    id: 'prd_05',
    name: 'Kopi Arabika Gayo Sangrai Medium',
    category: 'Kuliner',
    price: 88000,
    stock: 34,
    unit: 'pack',
    imageUrl: getSampleImageForCategory('Kuliner'),
    merchant: { businessName: 'Kopi Lereng Gayo', city: 'Aceh Tengah' },
  },
  {
    id: 'prd_06',
    name: 'Cangkir Terakota Kasongan Glasir Matte',
    category: 'Kriya',
    price: 145000,
    stock: 3,
    unit: 'set',
    imageUrl: getSampleImageForCategory('Kriya'),
    merchant: { businessName: 'Gerabah Kasongan Jaya', city: 'Bantul' },
  },
];

let allHomeProducts = [];
let usingPreview = false;

function renderSkeletons(count = 6) {
  const grid = document.getElementById('featured-products');
  if (!grid) return;

  grid.innerHTML = Array.from({ length: count })
    .map(
      () => `
      <div class="neu-card skeleton-card" aria-hidden="true">
        <div class="skeleton-block" style="height:144px;"></div>
        <div class="skeleton-block" style="height:18px;width:45%;"></div>
        <div class="skeleton-block" style="height:22px;width:85%;"></div>
        <div class="skeleton-block" style="height:36px;width:100%;"></div>
      </div>
    `
    )
    .join('');
}

function renderProducts(products, { preview = false } = {}) {
  const grid = document.getElementById('featured-products');
  if (!grid) return;

  if (!Array.isArray(products) || products.length === 0) {
    grid.innerHTML = `
      <div class="catalog-empty">
        <strong>Belum ada produk di kategori ini.</strong>
        <span>Coba kategori lain dulu atau lihat semua produk di etalase.</span>
      </div>
    `;
    return;
  }

  grid.innerHTML = products
    .slice(0, 6)
    .map((p) =>
      renderProductCard(p, {
        webBase: WEB_BASE,
        mode: 'home',
        showMerchant: true,
        preview,
      })
    )
    .join('');

  attachCardImageFallbacks(grid);
}

function filterCategorySync(category = 'Semua') {
  const source = usingPreview ? DEMO_PRODUCTS : allHomeProducts;
  const filtered =
    category === 'Semua'
      ? source
      : source.filter((p) => normalizeCategory(p.category) === category);

  renderProducts(filtered, { preview: usingPreview });
}

function bindCategoryFilters() {
  const filterWrap = document.getElementById('category-filters');
  if (!filterWrap) return;

  filterWrap.addEventListener('click', (event) => {
    const btn = event.target.closest('button[data-category]');
    if (!btn) return;

    filterWrap.querySelectorAll('button[data-category]').forEach((item) => {
      const isCurrent = item === btn;
      item.classList.toggle('is-active', isCurrent);
      item.setAttribute('aria-pressed', String(isCurrent));
    });

    const category = btn.dataset.category || 'Semua';
    filterCategorySync(category);
  });
}

async function initHome() {
  bindCategoryFilters();
  renderSkeletons(6);

  try {
    const res = await productsApi.list({ limit: 50 });
    allHomeProducts = res?.data || [];
    usingPreview = false;
    const note = document.getElementById('catalog-note');
    if (note) note.hidden = true;
    renderProducts(allHomeProducts, { preview: false });
  } catch {
    usingPreview = true;
    const note = document.getElementById('catalog-note');
    if (note) {
      note.textContent = 'Layanan katalog belum aktif. Produk di bawah ini hanya contoh, bukan stok atau pesanan aktif.';
      note.hidden = false;
    }
    renderProducts(DEMO_PRODUCTS, { preview: true });
  }
}

if (!roleDashboard) {
  initHome();
}
