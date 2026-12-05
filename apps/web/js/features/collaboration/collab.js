import { renderNavbar } from '../../components/navbar.js';
import { collabApi } from '../../lib/api.js';
import { isLoggedIn } from '../../lib/auth.js';

renderNavbar('collab');

const STATUS_BADGE = {
  active: 'badge--success',
  proposed: 'badge--warning',
  completed: 'badge--info',
  cancelled: 'badge--danger',
};

const STATUS_LABEL = {
  active: 'Aktif',
  proposed: 'Usulan',
  completed: 'Selesai',
  cancelled: 'Dibatalkan',
};

const TYPE_LABEL = {
  bundle: 'Paket Bundle',
  supply: 'Rantai Pasok',
  event: 'Event Bersama',
  procurement: 'Pengadaan Bersama',
};

async function load() {
  const el = document.getElementById('collab-list');
  try {
    const { data } = await collabApi.list();
    if (!data.length) {
      el.innerHTML = '<div class="empty">Belum ada kolaborasi</div>';
      return;
    }

    el.innerHTML = data
      .map(
        (c) => `
      <div class="card">
        <div class="flex items-center justify-between mb-2">
          <span class="badge ${STATUS_BADGE[c.status] || 'badge--neutral'}">${STATUS_LABEL[c.status] || c.status}</span>
          <span class="badge badge--neutral">${TYPE_LABEL[c.type] || c.type}</span>
        </div>
        <h3 class="card__title">${escapeHtml(c.title)}</h3>
        <p class="card__meta mt-2">${escapeHtml(c.description)}</p>
        <p class="text-muted mt-4" style="font-size:0.75rem">
          Partner: ${(c.partnerIds || []).length + 1} UMKM
        </p>
      </div>
    `
      )
      .join('');
  } catch (err) {
    el.innerHTML = `<div class="empty">Gagal memuat: ${err.message}<br/><small>${!isLoggedIn() ? 'Beberapa data mungkin memerlukan login' : ''}</small></div>`;
  }
}

function escapeHtml(s) {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

load();
