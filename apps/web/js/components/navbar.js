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
  { href: pageUrl('reports.html'), label: 'Laporan', icon: 'chart', page: 'reports', roles: ['merchant', 'curator'] },
  { href: pageUrl('collab.html'), label: 'Kolaborasi', icon: 'users', page: 'collab', roles: ['merchant', 'admin', 'curator'] },
  { href: pageUrl('admin.html'), label: 'Admin', icon: 'shieldCheck', page: 'admin', roles: ['admin', 'curator'] },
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
    .replace(/>/g, '&gt;');
}

function renderAuthActions({ loggedIn, user, role, logoutId }) {
  if (loggedIn) {
    return `
      <span class="navbar__user">${escapeHtml(user?.name || '')} &middot; ${escapeHtml(ROLE_LABELS[role] || role)}</span>
      <button type="button" class="btn btn--outline btn--sm" id="${logoutId}">
        ${icon('logout')} <span>Keluar</span>
      </button>
    `;
  }
  return `
    <a href="${pageUrl('login.html')}" class="btn btn--outline btn--sm">${icon('login')} <span>Masuk</span></a>
    <a href="${pageUrl('register.html')}" class="btn btn--primary btn--sm"><span>Daftar</span></a>
  `;
}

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
    if (!loggedIn) return l.page === 'market';
    return l.roles.includes(role);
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
              ${icon(l.icon)}
              <span>${l.label}</span>
            </a>
          `
            )
            .join('')}
        </div>
        <div class="navbar__actions">
          ${renderAuthActions({ loggedIn, user, role, logoutId: 'btn-logout' })}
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
  document.getElementById('btn-mobile-logout')?.addEventListener('click', logout);

  ensureGlobalFooter();
}
