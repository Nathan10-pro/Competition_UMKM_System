import { icon } from './icons.js';
import { isLoggedIn, getUser, getMerchantProfile, getRole, logout, resolveDisplayName, getHomeForRole } from '../lib/auth.js';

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

const PUBLIC_NAV_LINKS = [
  { href: '#beranda', label: 'Beranda', id: 'beranda' },
  { href: '#tentang', label: 'Tentang Kami', id: 'tentang' },
  { href: '#fitur', label: 'Fitur', id: 'fitur' },
  { href: '#cara-kerja', label: 'Cara Kerja', id: 'cara-kerja' },
  { href: '#manfaat', label: 'Manfaat', id: 'manfaat' },
  { href: '#faq', label: 'FAQ', id: 'faq' },
  { href: '#kontak', label: 'Kontak', id: 'kontak' },
];

const MERCHANT_LINKS = [
  { href: pageUrl('dashboard.html'), label: 'Dashboard', icon: 'dashboard', page: 'dashboard' },
  { href: pageUrl('umkm.html'), label: 'Katalog', icon: 'package', page: 'umkm' },
  { href: pageUrl('collab.html'), label: 'Kolaborasi', icon: 'users', page: 'collab' },
];

const CURATOR_LINKS = [
  { href: pageUrl('admin.html'), label: 'Kurasi & Admin', icon: 'shieldCheck', page: 'admin' },
  { href: pageUrl('reports.html'), label: 'Laporan Ekosistem', icon: 'chart', page: 'reports' },
  { href: pageUrl('collab.html'), label: 'Kolaborasi', icon: 'users', page: 'collab' },
];

const BUYER_LINKS = [
  { href: pageUrl('market.html'), label: 'Etalase', icon: 'store', page: 'market' },
  { href: pageUrl('store.html'), label: 'Daftar Toko', icon: 'mapPin', page: 'store' },
  { href: pageUrl('collab.html'), label: 'Kolaborasi', icon: 'users', page: 'collab', roles: ['buyer', 'merchant', 'curator'] },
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
    const displayName = resolveDisplayName(user) || 'Pengguna';
    return `
      <span class="navbar__user">${escapeHtml(displayName)} &middot; ${escapeHtml(ROLE_LABELS[role] || role)}</span>
      <button type="button" class="btn btn--outline btn--sm" id="${logoutId}">
        ${icon('logout')} <span>Keluar</span>
      </button>
    `;
  }
  return `
    <a href="${pageUrl('login.html')}" class="btn btn--outline btn--sm">${icon('login')} <span>Masuk</span></a>
    <a href="${pageUrl('register.html')}" class="btn btn--primary btn--sm"><span>Mulai Sekarang</span></a>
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

function ensureBuyerFooter() {
  if (typeof document === 'undefined') return;
  if (document.querySelector('footer.site-footer, footer.home-footer, footer.lp-footer')) return;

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
        <a href="${pageUrl('market.html')}">Etalase</a>
        <a href="${pageUrl('store.html')}">Daftar Toko</a>
        <a href="${pageUrl('login.html')}">Masuk</a>
        <a href="${pageUrl('register.html')}">Daftar</a>
      </nav>
    </div>
  `;
  document.body.appendChild(footer);
}

function renderPublicNavbar(el) {
  el.innerHTML = `
    <header class="lp-nav-wrap" id="nav">
      <div class="lp-nav">
        <a href="#beranda" class="lp-brand">
          <span class="lp-brand__mark" aria-hidden="true">${icon('layers')}</span>
          <span class="lp-brand__text">KaryaLoka</span>
        </a>
        <nav class="lp-nav__links" aria-label="Navigasi Utama">
          ${PUBLIC_NAV_LINKS.map(
            (l, idx) =>
              `<a href="${l.href}" class="lp-nav__link ${idx === 0 ? 'is-active' : ''}" data-section="${l.id}">${l.label}</a>`
          ).join('')}
        </nav>
        <div class="lp-nav__actions">
          <a href="${pageUrl('login.html')}" class="btn btn--outline btn--sm">Masuk</a>
          <a href="${pageUrl('register.html')}" class="btn btn--primary btn--sm">Mulai Sekarang</a>
        </div>
        <button type="button" class="lp-nav__toggle" id="lp-nav-toggle" aria-expanded="false" aria-controls="lp-mobile-drawer" aria-label="Buka menu navigasi">
          ${icon('menu')}
        </button>
      </div>
      <div class="lp-mobile-drawer" id="lp-mobile-drawer" hidden>
        <nav class="lp-mobile-drawer__links" aria-label="Navigasi Mobile">
          ${PUBLIC_NAV_LINKS.map(
            (l) => `<a href="${l.href}" class="lp-mobile-drawer__link" data-section="${l.id}">${l.label}</a>`
          ).join('')}
        </nav>
        <div class="lp-mobile-drawer__actions">
          <a href="${pageUrl('login.html')}" class="btn btn--outline btn--block">Masuk</a>
          <a href="${pageUrl('register.html')}" class="btn btn--primary btn--block">Mulai Sekarang</a>
        </div>
      </div>
    </header>
  `;

  const navWrap = document.getElementById('nav');
  const toggleBtn = document.getElementById('lp-nav-toggle');
  const drawer = document.getElementById('lp-mobile-drawer');

  const closeDrawer = () => {
    if (!drawer) return;
    drawer.hidden = true;
    toggleBtn?.setAttribute('aria-expanded', 'false');
  };

  toggleBtn?.addEventListener('click', () => {
    const isOpen = !drawer.hidden;
    drawer.hidden = isOpen;
    toggleBtn.setAttribute('aria-expanded', String(!isOpen));
  });

  el.querySelectorAll('a[href^="#"]').forEach((link) => {
    link.addEventListener('click', (e) => {
      const targetId = link.getAttribute('href').slice(1);
      const targetEl = document.getElementById(targetId);
      if (targetEl) {
        e.preventDefault();
        closeDrawer();
        targetEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    });
  });

  window.addEventListener(
    'scroll',
    () => {
      navWrap?.classList.toggle('is-scrolled', window.scrollY > 12);

      const scrollPos = window.scrollY + 120;
      let currentId = PUBLIC_NAV_LINKS[0].id;
      for (const item of PUBLIC_NAV_LINKS) {
        const sec = document.getElementById(item.id);
        if (sec && sec.offsetTop <= scrollPos) {
          currentId = item.id;
        }
      }
      el.querySelectorAll('[data-section]').forEach((a) => {
        a.classList.toggle('is-active', a.dataset.section === currentId);
      });
    },
    { passive: true }
  );
}

function getShellLinksForRole(role) {
  if (role === 'merchant') return MERCHANT_LINKS;
  if (role === 'curator') return CURATOR_LINKS;
  return BUYER_LINKS;
}

function renderAppShell(el, activePage, { user, merchant, role, loggedIn }) {
  const links = getShellLinksForRole(role);
  const logoutIcon = icon('logout');
  const navHtml = links
    .map(
      (l) => `
      <a href="${l.href}" class="app-nav__link ${activePage === l.page ? 'is-active' : ''}"${activePage === l.page ? ' aria-current="page"' : ''}>
        ${icon(l.icon)}<span>${l.label}</span>
      </a>`
    )
    .join('');

  const displayName = resolveDisplayName(user) || (role === 'merchant' ? 'Pemilik Usaha' : 'Pengguna');
  const foot = loggedIn
    ? `<div class="app-user"><span class="app-user__av" aria-hidden="true">${escapeHtml(displayName.charAt(0).toUpperCase())}</span>
         <div class="app-user__meta"><div class="app-user__name">${escapeHtml(displayName)}</div><small>${escapeHtml(ROLE_LABELS[role] || role)}</small></div></div>
       <button type="button" class="btn btn--outline btn--sm" id="btn-logout">${logoutIcon}<span>Keluar</span></button>`
    : `<a href="${pageUrl('login.html')}" class="btn btn--outline btn--sm"><span>Masuk</span></a>
       <a href="${pageUrl('register.html')}" class="btn btn--primary btn--sm"><span>Mulai Sekarang</span></a>`;

  const current = links.find((l) => l.page === activePage)?.label || 'KaryaLoka';
  const today = new Intl.DateTimeFormat('id-ID', {
    weekday: 'long',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(new Date());
  const homeHref = getHomeForRole(role);
  const bizBadge = merchant?.businessName
    ? `<span class="app-top__biz">${escapeHtml(merchant.businessName)}</span>`
    : '';

  el.innerHTML = `
    <aside class="app-side" id="app-side" aria-label="Navigasi Utama KaryaLoka">
      <a href="${homeHref}" class="app-side__brand">
        <span class="app-side__mark" aria-hidden="true">K</span>
        <span><b>KaryaLoka</b><small>${role === 'merchant' ? 'Ruang Operasional UMKM' : role === 'curator' ? 'Panel Kurator' : 'Ruang Pembeli'}</small></span>
      </a>
      <nav class="app-side__nav" aria-label="Menu Utama">
        <p class="app-side__group">${role === 'merchant' ? 'Menu Utama' : 'Navigasi'}</p>
        ${navHtml}
      </nav>
      <div class="app-side__foot">${foot}</div>
    </aside>
    <div class="app-scrim" id="app-scrim" hidden></div>
    <header class="app-top">
      <div class="app-top__lead">
        <button type="button" class="app-top__menu" id="app-menu" aria-controls="app-side" aria-expanded="false" aria-label="Buka menu">
          ${icon('menu')}
        </button>
        <div class="app-top__crumb"><span>KaryaLoka /</span> ${escapeHtml(current)}</div>
      </div>
      <div class="app-top__right">
        ${bizBadge}
        <div class="app-top__date">${today}</div>
      </div>
    </header>`;

  const side = document.getElementById('app-side');
  const scrim = document.getElementById('app-scrim');
  const btn = document.getElementById('app-menu');
  const main = document.querySelector('main');
  const small = window.matchMedia('(max-width: 960px)');
  const setOpen = (open, restoreFocus = true) => {
    side.classList.toggle('is-open', open);
    scrim.hidden = !open;
    document.body.classList.toggle('nav-open', open);
    btn.setAttribute('aria-expanded', String(open));
    btn.setAttribute('aria-label', open ? 'Tutup menu' : 'Buka menu');
    main?.toggleAttribute('inert', open);
    if (open) side.querySelector('a, button')?.focus();
    else if (restoreFocus) btn.focus();
  };
  btn.addEventListener('click', () => setOpen(!side.classList.contains('is-open')));
  scrim.addEventListener('click', () => setOpen(false));
  side.addEventListener('click', (e) => {
    if (small.matches && e.target.closest('a')) setOpen(false, false);
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && side.classList.contains('is-open')) setOpen(false);
  });
  small.addEventListener('change', () => {
    if (!small.matches) setOpen(false, false);
  });
  document.getElementById('btn-logout')?.addEventListener('click', logout);
}

export function renderNavbar(activePage = '') {
  ensureFavicon();
  const el = document.getElementById('navbar');
  if (!el) return;

  if (activePage === 'index' || document.body.dataset.shell === 'public') {
    renderPublicNavbar(el);
    return;
  }

  const user = getUser();
  const merchant = getMerchantProfile();
  const role = getRole();
  const loggedIn = isLoggedIn();
  const logoSrc = pageUrl('assets/logo-mark.webp');

  if (document.body.dataset.shell === 'app') {
    renderAppShell(el, activePage, { user, merchant, role, loggedIn });
    return;
  }

  const visibleLinks = BUYER_LINKS.filter((l) => {
    if (!l.roles) return true;
    if (!loggedIn) return l.page === 'market';
    return l.roles.includes(role);
  });

  const isAuthPage = activePage === '' || activePage === 'auth';
  const brandHref = loggedIn ? getHomeForRole(role) : pageUrl('index.html');

  el.innerHTML = `
    <header class="mobile-topbar">
      <a href="${brandHref}" class="mobile-topbar__brand">
        <span class="navbar__brand-mark"><img src="${logoSrc}" alt="Logo KaryaLoka" width="32" height="32" /></span>
        <span>KaryaLoka</span>
      </a>
      <div class="mobile-topbar__actions">
        ${isAuthPage ? `<a href="${pageUrl('index.html')}" class="btn btn--outline btn--sm">Beranda</a>` : renderAuthActions({ loggedIn, user, role, logoutId: 'btn-mobile-logout' })}
      </div>
    </header>
    <nav class="navbar" id="nav" aria-label="Navigasi KaryaLoka">
      <div class="navbar__inner">
        <a href="${brandHref}" class="navbar__brand">
          <span class="navbar__brand-mark"><img src="${logoSrc}" alt="Logo KaryaLoka" width="32" height="32" /></span>
          <span>KaryaLoka</span>
        </a>
        <div class="navbar__links">
          ${
            isAuthPage
              ? `<a href="${pageUrl('index.html')}" class="navbar__link">${icon('home')}<span>Kembali ke Beranda</span></a>`
              : visibleLinks
                  .map(
                    (l) => `
            <a href="${l.href}" class="navbar__link ${activePage === l.page ? 'is-active' : ''}"${activePage === l.page ? ' aria-current="page"' : ''}>
              ${icon(l.icon)}
              <span>${l.label}</span>
            </a>
          `
                  )
                  .join('')
          }
        </div>
        <div class="navbar__actions">
          ${isAuthPage ? '' : renderAuthActions({ loggedIn, user, role, logoutId: 'btn-logout' })}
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

  if (!isAuthPage) {
    ensureBuyerFooter();
  }
}
