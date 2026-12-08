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
    .replace(/>/g, '&gt;');
}

export function renderNavbar(activePage = '') {
  const el = document.getElementById('navbar');
  if (!el) return;

  const user = getUser();
  const role = getRole();
  const loggedIn = isLoggedIn();
  const visibleLinks = LINKS.filter((l) => {
    if (!l.roles) return true;
    if (!loggedIn) return l.page === 'market';
    return l.roles.includes(role);
  });

  el.innerHTML = `
    <nav class="navbar" id="nav" aria-label="Navigasi Utama KaryaLoka">
      <div class="navbar__inner">
        <a href="${pageUrl('index.html')}" class="navbar__brand">
          <span class="navbar__brand-mark">${icon('layers')}</span>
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
          ${
            loggedIn
              ? `
            <span class="navbar__user">${escapeHtml(user?.name || '')} &middot; ${escapeHtml(ROLE_LABELS[role] || role)}</span>
            <button type="button" class="btn btn--outline btn--sm" id="btn-logout">
              ${icon('logout')} <span>Keluar</span>
            </button>
          `
              : `
            <a href="${pageUrl('login.html')}" class="btn btn--outline btn--sm">${icon('login')} <span>Masuk</span></a>
            <a href="${pageUrl('register.html')}" class="btn btn--primary btn--sm"><span>Daftar</span></a>
          `
          }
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
}
