import { icon } from './icons.js';
import { isLoggedIn, getUser, getRole, logout } from '../lib/auth.js';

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
  { href: pageUrl('market.html'), label: 'Etalase', icon: 'store', page: 'market', roles: ['buyer', 'admin'] },
  { href: pageUrl('orders.html'), label: 'Pesanan Saya', icon: 'package', page: 'orders', roles: ['buyer'] },
  { href: pageUrl('umkm.html'), label: 'Hub UMKM', icon: 'package', page: 'umkm', roles: ['merchant'] },
  { href: pageUrl('reports.html'), label: 'Laporan', icon: 'chart', page: 'reports', roles: ['merchant'] },
  { href: pageUrl('collab.html'), label: 'Kolaborasi', icon: 'users', page: 'collab', roles: ['merchant', 'admin'] },
  { href: pageUrl('admin.html'), label: 'Admin', icon: 'shieldCheck', page: 'admin', roles: ['admin'] },
];

const ROLE_LABELS = {
  buyer: 'Pembeli',
  merchant: 'Penjual',
  admin: 'Admin',
};

function escapeHtml(text) {
  return String(text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const PUBLIC_PAGES = ['index', 'market', 'store', 'collab', 'about'];

function ensureFavicon() {
  if (typeof document === 'undefined') return;
  if (document.querySelector('link[rel="icon"]')) return;
  const link = document.createElement('link');
  link.rel = 'icon';
  link.type = 'image/webp';
  link.href = pageUrl('assets/logo-mark.webp');
  document.head.appendChild(link);
}

function ensureGlobalFooter() {
  if (typeof document === 'undefined') return;
  if (document.querySelector('footer.site-footer, footer.home-footer')) return;

  const logoSrc = pageUrl('assets/logo-mark.webp');
  const footer = document.createElement('footer');
  footer.className = 'site-footer';
  footer.innerHTML = `
    <div class="container site-footer__inner">
      <div>
        <div class="site-footer__brand-row">
          <span class="navbar__brand-mark"><img src="${logoSrc}" alt="" width="28" height="28" /></span>
          <span class="site-footer__brand">KaryaLoka</span>
        </div>
        <p class="site-footer__sub">Dibuat lokal. Tumbuh bareng.</p>
      </div>
      <nav class="site-footer__links" aria-label="Tautan Footer">
        <a href="${pageUrl('index.html')}">Beranda</a>
        <a href="${pageUrl('market.html')}">Etalase</a>
        <a href="${pageUrl('store.html')}">Daftar Toko</a>
        <a href="${pageUrl('reports.html')}">Laporan Dampak</a>
        <a href="${pageUrl('collab.html')}">Kolaborasi</a>
        <a href="${pageUrl('login.html')}">Masuk</a>
        <a href="${pageUrl('register.html')}">Daftar</a>
      </nav>
    </div>
  `;
  document.body.appendChild(footer);
}

export function renderNavbar(activePage = '') {
  ensureFavicon();
  const el = document.getElementById('navbar');
  if (!el) return;

  const user = getUser();
  const role = getRole();
  const loggedIn = isLoggedIn();
  const logoSrc = pageUrl('assets/logo-mark.webp');
  const visibleLinks = LINKS.filter((l) => {
    if (!l.roles) return true;
    return loggedIn && l.roles.includes(role);
  });

  el.innerHTML = `
    <header class="mobile-topbar">
      <a href="${pageUrl('index.html')}" class="mobile-topbar__brand">
        <span class="navbar__brand-mark"><img src="${logoSrc}" alt="Logo KaryaLoka" width="32" height="32" /></span>
        <span>KaryaLoka</span>
      </a>
      <div class="mobile-topbar__actions">
        ${renderAuthActions({ loggedIn, user, role, logoutId: 'btn-mobile-logout' })}
      </div>
    </header>
    <nav class="navbar" id="nav" aria-label="Navigasi Utama KaryaLoka">
      <div class="navbar__inner">
        <a href="${pageUrl('index.html')}" class="navbar__brand">
          <span class="navbar__brand-mark"><img src="${logoSrc}" alt="Logo KaryaLoka" width="32" height="32" /></span>
          <span>KaryaLoka</span>
        </a>
        <div class="navbar__links">
          ${visibleLinks
            .map(
              (l) => `
            <a href="${l.href}" class="navbar__link ${activePage === l.page ? 'is-active' : ''}"${activePage === l.page ? ' aria-current="page"' : ''}>
              <span>${l.label}</span>
            </a>
          `
              )
              .join('')}
          </div>
          <div class="navbar__actions">
            ${
              loggedIn
                ? `
            <span class="navbar__user">${escapeHtml(user?.name || '')} &middot; ${escapeHtml(ROLE_LABELS[role] || role)}</span>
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

  if (isPublicPage) {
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
