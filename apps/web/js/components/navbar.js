import { icon } from './icons.js';
import { isLoggedIn, getUser, getRole, logout } from '../lib/auth.js';

const LINKS = [
  { href: '/', label: 'Beranda', icon: 'home', page: 'index' },
  { href: '/market.html', label: 'Etalase', icon: 'store', page: 'market' },
  { href: '/umkm.html', label: 'Hub UMKM', icon: 'package', page: 'umkm', roles: ['merchant'] },
  { href: '/reports.html', label: 'Laporan', icon: 'chart', page: 'reports' },
  { href: '/collab.html', label: 'Kolaborasi', icon: 'users', page: 'collab' },
];

export function renderNavbar(activePage = '') {
  const el = document.getElementById('navbar');
  if (!el) return;

  const user = getUser();
  const role = getRole();
  const loggedIn = isLoggedIn();

  const visibleLinks = LINKS.filter((l) => {
    if (!l.roles) return true;
    return loggedIn && l.roles.includes(role);
  });

  el.innerHTML = `
    <nav class="navbar" id="nav">
      <div class="navbar__inner">
        <a href="/" class="navbar__brand">
          ${icon('leaf')}
          <span>KaryaLoka</span>
        </a>
        <div class="navbar__links">
          ${visibleLinks
            .map(
              (l) => `
            <a href="${l.href}" class="navbar__link ${activePage === l.page ? 'is-active' : ''}">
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
            <span class="navbar__user">${user?.name || ''} · ${role}</span>
            <button class="btn btn--ghost btn--sm" id="btn-logout">
              ${icon('logout')} Keluar
            </button>
          `
              : `
            <a href="/login.html" class="btn btn--outline btn--sm">${icon('login')} Masuk</a>
            <a href="/register.html" class="btn btn--primary btn--sm">Daftar</a>
          `
          }
        </div>
      </div>
    </nav>
  `;

  // Scroll shadow
  const nav = document.getElementById('nav');
  window.addEventListener('scroll', () => {
    nav?.classList.toggle('is-scrolled', window.scrollY > 8);
  });

  document.getElementById('btn-logout')?.addEventListener('click', logout);
}
