import { renderNavbar } from '../../components/navbar.js';
import { collabApi } from '../../lib/api.js';
import { isLoggedIn, getRole, getUser } from '../../lib/auth.js';
import { showToast, openModal, closeModal, setupModalClose } from '../../components/ui.js';

renderNavbar('collab');
setupModalClose();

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

let currentType = '';
let currentScope = 'all';
let partnersLoaded = false;

function escapeHtml(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function setupControls() {
  const loggedIn = isLoggedIn();
  const role = getRole();

  const addBtn = document.getElementById('btn-add-collab');
  const loginCta = document.getElementById('collab-login-cta');
  const scopeToggle = document.getElementById('collab-scope-toggle');

  if (loggedIn && role === 'merchant') {
    addBtn.style.display = 'inline-flex';
    scopeToggle.style.display = 'inline-flex';
  } else if (!loggedIn) {
    loginCta.style.display = 'inline-flex';
  }

  addBtn?.addEventListener('click', async () => {
    document.getElementById('collab-form').reset();
    openModal('collab-modal');
    if (!partnersLoaded) {
      await loadPartnersChecklist();
    } else {
      document.querySelectorAll('#cf-partners input[type="checkbox"]').forEach((cb) => {
        cb.checked = false;
      });
    }
  });

  document.getElementById('collab-filter-type')?.addEventListener('change', (e) => {
    currentType = e.target.value;
    loadCollaborations();
  });

  document.querySelectorAll('[data-collab-scope]').forEach((btn) => {
    btn.addEventListener('click', () => {
      currentScope = btn.dataset.collabScope || 'all';
      document.querySelectorAll('[data-collab-scope]').forEach((b) => {
        const active = b === btn;
        b.classList.toggle('is-active', active);
        b.setAttribute('aria-pressed', String(active));
      });
      loadCollaborations();
    });
  });

  document.getElementById('collab-form')?.addEventListener('submit', (event) => {
    event.preventDefault();
    handleCreateCollab();
  });
}

async function loadPartnersChecklist() {
  const container = document.getElementById('cf-partners');
  if (!container) return;

  try {
    const { data } = await collabApi.partners();
    const partners = data || [];
    partnersLoaded = true;
    if (!partners.length) {
      container.innerHTML = '<div class="text-muted" style="font-size:0.8rem">Belum ada UMKM mitra lain</div>';
      return;
    }

    container.innerHTML = partners
      .map(
        (m) => `
      <label class="partner-check-item">
        <input type="checkbox" name="partnerIds" value="${escapeHtml(m.id)}" />
        <span>
          <strong>${escapeHtml(m.businessName)}</strong>
          <small class="text-muted"> · ${escapeHtml(m.city)} (${escapeHtml(m.category)})</small>
        </span>
      </label>
    `
      )
      .join('');
  } catch (err) {
    container.innerHTML = `<div class="text-muted" style="font-size:0.8rem">Gagal memuat mitra: ${escapeHtml(err.message)}</div>`;
  }
}

async function handleCreateCollab() {
  const title = document.getElementById('cf-title').value.trim();
  const type = document.getElementById('cf-type').value;
  const description = document.getElementById('cf-desc').value.trim();
  const targetNote = document.getElementById('cf-target').value.trim();
  const partnerIds = Array.from(
    document.querySelectorAll('#cf-partners input[type="checkbox"]:checked')
  ).map((el) => el.value);

  if (title.length < 3 || description.length < 5) {
    showToast('Judul minimal 3 karakter dan deskripsi minimal 5 karakter', 'error');
    return;
  }

  try {
    await collabApi.create({ title, type, description, partnerIds, targetNote });
    closeModal('collab-modal');
    showToast('Ajakan kolaborasi berhasil dibuat!', 'success');
    await loadCollaborations();
  } catch (err) {
    showToast(err.message || 'Gagal membuat kolaborasi', 'error');
  }
}

function getActionButtonsHtml(collab, currentUser, currentRole) {
  if (!currentUser) return '';
  const isParticipant =
    currentRole === 'admin' ||
    collab.initiatorId === currentUser.id ||
    Boolean(collab.partnerIds?.includes(currentUser.id));

  if (!isParticipant) return '';
  if (collab.status === 'completed' || collab.status === 'cancelled') return '';

  const buttons = [];
  if (collab.status === 'proposed') {
    buttons.push(
      `<button type="button" class="btn btn--secondary btn--sm" data-collab-status="${escapeHtml(collab.id)}" data-next="active">Aktifkan</button>`
    );
  }
  if (collab.status === 'active') {
    buttons.push(
      `<button type="button" class="btn btn--primary btn--sm" data-collab-status="${escapeHtml(collab.id)}" data-next="completed">Selesaikan</button>`
    );
  }
  buttons.push(
    `<button type="button" class="btn btn--outline btn--sm" data-collab-status="${escapeHtml(collab.id)}" data-next="cancelled" style="color:var(--color-danger)">Batalkan</button>`
  );

  return `<div class="collab-card__actions">${buttons.join('')}</div>`;
}

async function loadCollaborations() {
  const el = document.getElementById('collab-list');
  const countEl = document.getElementById('collab-count');
  const currentUser = getUser();
  const currentRole = getRole();

  try {
    const params = {};
    if (currentType) params.type = currentType;
    if (currentScope === 'mine' && currentUser) params.scope = 'mine';

    const { data } = await collabApi.list(params);
    const items = data || [];
    if (countEl) {
      countEl.textContent = `${items.length} kolaborasi ditampilkan`;
    }

    if (!items.length) {
      el.innerHTML = '<div class="empty">Belum ada kolaborasi pada filter ini</div>';
      return;
    }

    el.innerHTML = items
      .map((c) => {
        const initiatorText = c.initiator
          ? `${escapeHtml(c.initiator.businessName)} (${escapeHtml(c.initiator.city)})`
          : escapeHtml(c.initiatorId);
        const partnerBadges = (c.partners || []).length
          ? c.partners
              .map(
                (p) =>
                  `<span class="badge badge--neutral">${escapeHtml(p.businessName)}</span>`
              )
              .join(' ')
          : `<span class="text-muted" style="font-size:0.75rem">${(c.partnerIds || []).length} mitra</span>`;

        return `
      <article class="card collab-card">
        <div class="flex items-center justify-between mb-2" style="gap:8px;flex-wrap:wrap">
          <span class="badge ${STATUS_BADGE[c.status] || 'badge--neutral'}">${STATUS_LABEL[c.status] || escapeHtml(c.status)}</span>
          <span class="badge badge--neutral">${TYPE_LABEL[c.type] || escapeHtml(c.type)}</span>
        </div>
        <h3 class="card__title">${escapeHtml(c.title)}</h3>
        <p class="card__meta mt-2">${escapeHtml(c.description)}</p>
        ${c.targetNote ? `<p class="mt-2" style="font-size:0.82rem;color:var(--forest);font-weight:600">Target: ${escapeHtml(c.targetNote)}</p>` : ''}
        <p class="text-muted mt-4" style="font-size:0.8rem">
          Inisiator: <strong>${initiatorText}</strong>
        </p>
        <div class="flex gap-1 mt-2" style="flex-wrap:wrap;align-items:center">
          <span class="text-muted" style="font-size:0.78rem">Partner:</span>
          ${partnerBadges}
        </div>
        ${getActionButtonsHtml(c, currentUser, currentRole)}
      </article>
    `;
      })
      .join('');

    el.querySelectorAll('[data-collab-status]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        try {
          await collabApi.updateStatus(btn.dataset.collabStatus, btn.dataset.next);
          showToast('Status kolaborasi diperbarui', 'success');
          loadCollaborations();
        } catch (err) {
          showToast(err.message || 'Gagal memperbarui status', 'error');
        }
      });
    });
  } catch (err) {
    el.innerHTML = `<div class="empty">Gagal memuat: ${escapeHtml(err.message)}</div>`;
  }
}

setupControls();
loadCollaborations();
