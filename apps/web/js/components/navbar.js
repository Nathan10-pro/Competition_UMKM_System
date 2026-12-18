import { icon } from './icons.js';
import { isLoggedIn, getUser, getRole, logout, resolveDisplayName } from '../lib/auth.js';
import { cartCount } from '../features/market/cart.js';

const WEB_BASE = new URL('../../', import.meta.url);
const IS_ROOT_ENTRY =
  typeof window !== 'undefined' &&
  !window.location.pathname.includes('/apps/web/') &&
  WEB_BASE.pathname.includes('/apps/web/');

function pageUrl(file) {
  if (file === 'index.html' && IS_ROOT_ENTRY) {
    return new URL('../../../../index.html', import.meta.url).pathname;
  }
  return new URL(file, WEB_BASE).pathname;
}

const LINKS = [
  { href: pageUrl('index.html'), label: 'Beranda', icon: 'home', page: 'index' },
  { href: pageUrl('market.html'), label: 'Etalase', icon: 'store', page: 'market', roles: ['buyer', 'admin', 'curator'] },
  { href: pageUrl('orders.html'), label: 'Pesanan Saya', icon: 'package', page: 'orders', roles: ['buyer'] },
  { href: pageUrl('dashboard.html'), label: 'Dashboard', icon: 'dashboard', page: 'dashboard', roles: ['merchant'] },
  { href: pageUrl('umkm.html'), label: 'Katalog', icon: 'package', page: 'umkm', roles: ['merchant'] },
  { href: pageUrl('collab.html'), label: 'Kolaborasi', icon: 'users', page: 'collab', roles: ['merchant', 'admin', 'curator'] },
  { href: pageUrl('admin.html'), label: 'Kurasi & Admin', icon: 'shieldCheck', page: 'admin', roles: ['admin', 'curator'] },
  { href: pageUrl('reports.html'), label: 'Laporan', icon: 'chart', page: 'reports', roles: ['admin', 'curator'] },
];

const MERCHANT_SIDEBAR_ITEMS = [
  { href: pageUrl('dashboard.html'), label: 'Dashboard', icon: 'dashboard', page: 'dashboard' },
  { href: pageUrl('umkm.html'), label: 'Katalog', icon: 'package', page: 'umkm' },
  { href: pageUrl('collab.html'), label: 'Kolaborasi', icon: 'users', page: 'collab' },
];

const ADMIN_SIDEBAR_ITEMS = [
  { href: pageUrl('admin.html'), label: 'Kurasi & Admin', icon: 'shieldCheck', page: 'admin' },
  { href: pageUrl('reports.html'), label: 'Laporan Ekosistem', icon: 'chart', page: 'reports' },
  { href: pageUrl('collab.html'), label: 'Kolaborasi', icon: 'users', page: 'collab' },
];

const ROLE_LABELS = {
  buyer: 'Pembeli',
  merchant: 'Pelaku UMKM',
  admin: 'Admin',
  curator: 'Kurator',
};

function escapeHtml(text) {
  return String(text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatTodayId() {
  try {
    return new Intl.DateTimeFormat('id-ID', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    }).format(new Date());
  } catch {
    return '';
  }
}

function renderAppShell(el, activePage, user, role) {
  const isAdminRole = role === 'admin' || role === 'curator';
  const navItems = isAdminRole ? ADMIN_SIDEBAR_ITEMS : MERCHANT_SIDEBAR_ITEMS;
  const currentItem = navItems.find((item) => item.page === activePage) || navItems[0];
  const displayName = resolveDisplayName(user) || 'Pengguna';
  const initial = displayName.charAt(0).toUpperCase() || 'K';
  const businessName = user?.merchantName || user?.businessName || '';
  const logoSrc = pageUrl('assets/logo-mark.webp');
  const homeHref = isAdminRole ? pageUrl('admin.html') : pageUrl('dashboard.html');

  el.innerHTML = `
    <aside class="app-side" id="app-sidebar" aria-label="Menu Aplikasi KaryaLoka">
      <a href="${homeHref}" class="app-side__brand">
        <span class="app-side__mark" aria-hidden="true">
          <img src="${logoSrc}" alt="" width="28" height="28" style="border-radius:8px;object-fit:contain" />
        </span>
        <div>
          <b>KaryaLoka</b>
          <small>${isAdminRole ? 'Panel Kurasi &amp; Admin' : 'Ruang Pelaku UMKM'}</small>
        </div>
      </a>

      <nav class="app-side__nav" aria-label="Navigasi Utama">
        <span class="app-side__group">${isAdminRole ? 'Administrasi' : 'Operasional'}</span>
        ${navItems
          .map(
            (item) => `
          <a href="${item.href}" class="app-nav__link ${activePage === item.page ? 'is-active' : ''}"${activePage === item.page ? ' aria-current="page"' : ''}>
            ${icon(item.icon)}
            <span>${escapeHtml(item.label)}</span>
          </a>
        `
          )
          .join('')}
      </nav>

      <div class="app-side__foot">
        <div class="app-user">
          <div class="app-user__av" aria-hidden="true">${escapeHtml(initial)}</div>
          <div class="app-user__meta">
            <div class="app-user__name">${escapeHtml(displayName)}</div>
            <small>${escapeHtml(ROLE_LABELS[role] || role)}</small>
          </div>
        </div>
        <button type="button" class="btn btn--outline btn--sm" id="btn-logout">
          ${icon('logout')}
          <span>Keluar</span>
        </button>
      </div>
    </aside>

    <div class="app-scrim" id="app-scrim" hidden></div>

    <header class="app-top">
      <div class="app-top__lead">
        <button
          type="button"
          class="app-top__menu"
          id="app-menu-btn"
          aria-label="Buka menu navigasi"
          aria-controls="app-sidebar"
          aria-expanded="false"
        >
          ${icon('menu')}
        </button>
        <div class="app-top__crumb">
          <span>KaryaLoka /</span> ${escapeHtml(currentItem?.label || 'Aplikasi')}
        </div>
      </div>
      <div class="app-top__right">
        ${businessName ? `<span class="app-top__biz">${escapeHtml(businessName)}</span>` : ''}
        <span class="app-top__date">${escapeHtml(formatTodayId())}</span>
      </div>
    </header>
  `;

  document.getElementById('btn-logout')?.addEventListener('click', logout);

  const sidebar = document.getElementById('app-sidebar');
  const scrim = document.getElementById('app-scrim');
  const menuBtn = document.getElementById('app-menu-btn');

  const closeSidebar = () => {
    sidebar?.classList.remove('is-open');
    if (scrim) scrim.hidden = true;
    menuBtn?.setAttribute('aria-expanded', 'false');
    document.body.classList.remove('nav-open');
  };

  const openSidebar = () => {
    sidebar?.classList.add('is-open');
    if (scrim) scrim.hidden = false;
    menuBtn?.setAttribute('aria-expanded', 'true');
    document.body.classList.add('nav-open');
  };

  menuBtn?.addEventListener('click', () => {
    if (sidebar?.classList.contains('is-open')) closeSidebar();
    else openSidebar();
  });

  scrim?.addEventListener('click', closeSidebar);
  sidebar?.querySelectorAll('.app-nav__link').forEach((link) => {
    link.addEventListener('click', closeSidebar);
  });

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && sidebar?.classList.contains('is-open')) {
      closeSidebar();
    }
  });
}

const PUBLIC_PAGES = ['index', 'market', 'store', 'collab', 'about'];

function getPublicLinks(role, loggedIn) {
  const base = [
    { href: pageUrl('index.html'), label: 'Beranda', page: 'index' },
    {
      label: 'Jelajahi',
      page: 'market',
      children: [
        { href: pageUrl('market.html'), label: 'Semua produk' },
        { href: pageUrl('store.html'), label: 'Semua toko UMKM' },
      ],
    },
    {
      label: 'Kategori',
      page: 'categories',
      children: ['Kuliner', 'Kriya', 'Fesyen', 'Agro'].map((category) => ({
        href: `${pageUrl('market.html')}?category=${encodeURIComponent(category)}`,
        label: category,
      })),
    },
  ];
  if (loggedIn && role === 'buyer') {
    base.push({ href: pageUrl('orders.html'), label: 'Pesanan Saya', page: 'orders' });
  }
  return base;
}

export function renderNavbar(activePage = '') {
  const el = document.getElementById('navbar');
  if (!el) return;

  const user = getUser();
  const role = getRole();
  const loggedIn = isLoggedIn();
  const wantsAppShell = document.body?.dataset?.shell === 'app';
  const isInternalRole = role === 'merchant' || role === 'admin' || role === 'curator';

  if (wantsAppShell && loggedIn && isInternalRole) {
    renderAppShell(el, activePage, user, role);
    return;
  }

  // Pastikan halaman bersama seperti Kolaborasi kembali ke layout topbar jika dibuka pembeli atau tamu
  if (wantsAppShell && (!loggedIn || !isInternalRole)) {
    delete document.body.dataset.shell;
  }

  const isPublicPage = PUBLIC_PAGES.includes(activePage);
  const logoSrc = pageUrl('assets/logo-mark.webp');
  const visibleLinks = isPublicPage
    ? getPublicLinks(role, loggedIn)
    : LINKS.filter((l) => {
        if (!l.roles) return true;
        if (!loggedIn) return l.page === 'market';
        return l.roles.includes(role);
      });
  const searchQuery = isPublicPage
    ? escapeHtml(new URLSearchParams(window.location.search).get('q') || '')
    : '';
  const displayName = resolveDisplayName(user) || user?.name || '';

  el.innerHTML = `
    <nav class="navbar ${isPublicPage ? 'navbar--public' : ''}" id="nav" aria-label="Navigasi Utama KaryaLoka">
      <div class="navbar__inner">
        <div class="navbar__brand-group">
          <a href="${pageUrl('index.html')}" class="navbar__brand">
            <span class="navbar__brand-mark" aria-hidden="true"><img src="${logoSrc}" alt="" width="30" height="30" /></span>
            <span>KaryaLoka</span>
          </a>
          ${
            isPublicPage
              ? `
            <form class="navbar__search navbar__search--header" action="${pageUrl('market.html')}" method="get" role="search">
              <label class="sr-only" for="navbar-search-input">Cari produk atau toko</label>
              <input id="navbar-search-input" type="search" name="q" value="${searchQuery}" placeholder="Cari produk atau toko…" />
              <button type="submit" aria-label="Cari">${icon('search')}</button>
            </form>
          `
              : ''
          }
        </div>
        ${
          isPublicPage
            ? `
          <button type="button" class="navbar__menu-toggle" aria-label="Buka navigasi" aria-expanded="false" aria-controls="navbar-panel" data-nav-panel-toggle>
            <span></span><span></span><span></span>
          </button>
        `
            : ''
        }
        <button type="button" class="navbar__scrim" aria-label="Tutup navigasi" data-nav-panel-close></button>
        <div class="navbar__right"${isPublicPage ? ' id="navbar-panel"' : ''}>
          <div class="navbar__links">
            ${visibleLinks
              .map(
                (l) => l.children
                  ? `
            <div class="navbar__dropdown">
              <button type="button" class="navbar__link navbar__dropdown-toggle ${activePage === l.page ? 'is-active' : ''}" aria-haspopup="true" aria-expanded="false" data-nav-dropdown-toggle>
                <span>${l.label}</span><span class="navbar__dropdown-caret" aria-hidden="true"></span>
              </button>
              <div class="navbar__dropdown-menu">
                ${l.children.map((child) => `<a href="${child.href}">${child.label}</a>`).join('')}
              </div>
            </div>
          `
                  : `
            <a href="${l.href}" class="navbar__link ${activePage === l.page ? 'is-active' : ''}"${activePage === l.page ? ' aria-current="page"' : ''}>
              <span>${l.label}</span>
            </a>
          `
              )
              .join('')}
          </div>
          <div class="navbar__actions">
            ${
              isPublicPage || activePage === 'orders'
                ? `
            <a class="navbar__cart" href="${pageUrl('market.html')}#cart" aria-label="Lihat keranjang" title="Lihat keranjang">
              ${icon('cart')}
              <span class="navbar__cart-label">Keranjang</span>
              <span class="navbar__cart-count" data-navbar-cart-count>${cartCount()}</span>
            </a>
          `
                : ''
            }
            ${
              loggedIn
                ? `
            <span class="navbar__user">${escapeHtml(displayName)} &middot; ${escapeHtml(ROLE_LABELS[role] || role)}</span>
            <button type="button" class="btn btn--outline btn--sm" id="btn-logout">
              ${icon('logout')} <span>Keluar</span>
            </button>
          `
                : `
              <a href="${pageUrl('login.html')}" class="btn btn--primary btn--sm"><span>Masuk</span></a>
          `
            }
          </div>
        </div>
      </div>
    </nav>
  `;

  const nav = document.getElementById('nav');
  window.addEventListener(
    'scroll',
    () => {
      nav?.classList.toggle('is-scrolled', window.scrollY > 8);
    },
    { passive: true }
  );

  document.getElementById('btn-logout')?.addEventListener('click', logout);

  const panelToggle = el.querySelector('[data-nav-panel-toggle]');
  const isMobileNav = () => window.matchMedia('(max-width: 768px)').matches;
  const syncPanelVisibility = () => {
    const panel = el.querySelector('.navbar__right');
    if (!panel) return;
    if (isMobileNav()) {
      panel.setAttribute('aria-hidden', String(!nav?.classList.contains('is-panel-open')));
    } else {
      panel.removeAttribute('aria-hidden');
    }
  };
  const closePanel = () => {
    nav?.classList.remove('is-panel-open');
    panelToggle?.setAttribute('aria-expanded', 'false');
    panelToggle?.setAttribute('aria-label', 'Buka navigasi');
    syncPanelVisibility();
    document.body.classList.remove('nav-panel-open');
  };
  const openPanel = () => {
    nav?.classList.add('is-panel-open');
    panelToggle?.setAttribute('aria-expanded', 'true');
    panelToggle?.setAttribute('aria-label', 'Tutup navigasi');
    syncPanelVisibility();
    document.body.classList.add('nav-panel-open');
  };

  if (panelToggle) {
    syncPanelVisibility();
    window.addEventListener('resize', () => {
      if (!isMobileNav()) closePanel();
      else syncPanelVisibility();
    });
    panelToggle.addEventListener('click', () => {
      if (nav?.classList.contains('is-panel-open')) closePanel();
      else openPanel();
    });
    el.querySelector('[data-nav-panel-close]')?.addEventListener('click', closePanel);
    el.querySelectorAll('.navbar__links a').forEach((link) => {
      link.addEventListener('click', closePanel);
    });
  }

  if (isPublicPage || activePage === 'orders') {
    const footer = document.getElementById('public-footer');
    if (footer) {
      footer.innerHTML = `
        <footer class="home-footer">
          <div class="container">
            <div class="home-footer__columns">
              <section class="home-footer__column">
                <a href="${pageUrl('index.html')}" class="home-footer__brand">KaryaLoka</a>
                <p class="home-footer__sub">Ruang untuk menemukan karya lokal dan mendukung UMKM Indonesia tumbuh bersama.</p>
              </section>
              <nav class="home-footer__column" aria-label="Jelajahi">
                <h2 class="home-footer__heading">Jelajahi</h2>
                <a href="${pageUrl('market.html')}">Semua produk</a>
                <a href="${pageUrl('store.html')}">Semua toko UMKM</a>
                <a href="${pageUrl('collab.html')}">Kolaborasi</a>
              </nav>
              <nav class="home-footer__column" aria-label="Kategori">
                <h2 class="home-footer__heading">Kategori</h2>
                ${['Kuliner', 'Kriya', 'Fesyen', 'Agro'].map((category) => `<a href="${pageUrl('market.html')}?category=${encodeURIComponent(category)}">${category}</a>`).join('')}
              </nav>
              <nav class="home-footer__column" aria-label="Informasi">
                <h2 class="home-footer__heading">Informasi</h2>
                <a href="${pageUrl('about.html')}">Tentang KaryaLoka</a>
                <a href="${pageUrl('login.html')}">Masuk</a>
                <a href="${pageUrl('register.html')}">Daftar sebagai UMKM</a>
              </nav>
            </div>
            <div class="home-footer__bottom">
              <span>© ${new Date().getFullYear()} KaryaLoka</span>
              <span>Dibuat lokal. Tumbuh bareng.</span>
            </div>
          </div>
        </footer>
      `;
    }
  }

  const dropdowns = el.querySelectorAll('.navbar__dropdown');
  const canHover = () => window.matchMedia('(hover: hover) and (pointer: fine)').matches;
  const closeDropdown = (dropdown) => {
    dropdown.classList.remove('is-open');
    dropdown.querySelector('[data-nav-dropdown-toggle]')?.setAttribute('aria-expanded', 'false');
  };
  const openDropdown = (dropdown) => {
    dropdowns.forEach((other) => {
      if (other !== dropdown) closeDropdown(other);
    });
    dropdown.classList.add('is-open');
    dropdown.querySelector('[data-nav-dropdown-toggle]')?.setAttribute('aria-expanded', 'true');
  };

  dropdowns.forEach((dropdown) => {
    const toggle = dropdown.querySelector('[data-nav-dropdown-toggle]');
    toggle.addEventListener('pointerenter', () => {
      if (canHover()) openDropdown(dropdown);
    });
    dropdown.addEventListener('pointerleave', () => {
      if (canHover()) closeDropdown(dropdown);
    });
    dropdown.addEventListener('focusin', () => openDropdown(dropdown));
    dropdown.addEventListener('focusout', (event) => {
      if (!dropdown.contains(event.relatedTarget)) closeDropdown(dropdown);
    });
    toggle.addEventListener('click', (event) => {
      if (canHover()) {
        if (event.detail === 0) openDropdown(dropdown);
        else toggle.blur();
        return;
      }
      openDropdown(dropdown);
    });
  });

  document.addEventListener('click', (event) => {
    if (el.contains(event.target)) return;
    dropdowns.forEach(closeDropdown);
  });

  el.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      dropdowns.forEach(closeDropdown);
      closePanel();
    }
  });
}
