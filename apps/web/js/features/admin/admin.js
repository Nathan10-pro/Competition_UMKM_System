import { renderNavbar } from '../../components/navbar.js';
import { adminApi } from '../../lib/api.js';
import { requireAuth } from '../../lib/auth.js';
import { showToast } from '../../components/ui.js';

let users = [];
let merchants = [];
let usersLoadStatus = 'loading';
let merchantsLoadStatus = 'loading';

function updateAdminMetrics() {
  const userCount = document.getElementById('admin-user-count');
  const userHint = document.getElementById('admin-user-count-hint');
  const suspendedCount = document.getElementById('admin-suspended-count');
  const merchantCount = document.getElementById('admin-merchant-count');
  const merchantHint = document.getElementById('admin-merchant-count-hint');
  const unverifiedCount = document.getElementById('admin-unverified-count');

  if (usersLoadStatus === 'error') {
    userCount.textContent = '—';
    suspendedCount.textContent = '—';
    userHint.textContent = 'Gagal memuat data pengguna';
  } else if (usersLoadStatus === 'loading') {
    userCount.textContent = '…';
    suspendedCount.textContent = '…';
    userHint.textContent = 'Memuat data pengguna';
  } else {
    userCount.textContent = String(users.length);
    suspendedCount.textContent = String(users.filter((user) => user.status === 'suspended').length);
    userHint.textContent = 'Akun terdaftar';
  }

  if (merchantsLoadStatus === 'error') {
    merchantCount.textContent = '—';
    unverifiedCount.textContent = '—';
    merchantHint.textContent = 'Gagal memuat data toko';
  } else if (merchantsLoadStatus === 'loading') {
    merchantCount.textContent = '…';
    unverifiedCount.textContent = '…';
    merchantHint.textContent = 'Memuat data toko';
  } else {
    merchantCount.textContent = String(merchants.length);
    unverifiedCount.textContent = String(merchants.filter((merchant) => !merchant.verified).length);
    merchantHint.textContent = 'Toko terdaftar';
  }
}

if (requireAuth(['admin', 'curator'])) {
  renderNavbar('admin');
  document.getElementById('btn-refresh-users').addEventListener('click', loadUsers);
  document.getElementById('btn-refresh-merchants').addEventListener('click', loadMerchants);
  loadAdmin();
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatDate(value) {
  return value ? new Date(value).toLocaleString('id-ID') : '—';
}

async function loadAdmin() {
  await Promise.all([loadUsers(), loadMerchants()]);
}

async function loadUsers() {
  const body = document.getElementById('admin-users');
  body.innerHTML = '<tr><td colspan="5" class="text-center text-muted">Memuat…</td></tr>';
  usersLoadStatus = 'loading';
  updateAdminMetrics();
  try {
    const { data } = await adminApi.users();
    users = data || [];
    usersLoadStatus = 'ready';
    updateAdminMetrics();
    body.innerHTML = users
      .map((user) => {
        const role = user.role === 'merchant' ? 'Penjual' : user.role === 'buyer' ? 'Pembeli' : 'Admin';
        const isSuspended = user.status === 'suspended';
        const details = (user.recentModeration || [])
          .map(
            (action) =>
              `<li>${escapeHtml(action.type)}: ${escapeHtml(action.reason)} <span class="text-muted">(${formatDate(action.createdAt)})</span></li>`
          )
          .join('');
        const actionButtons =
          user.role === 'admin'
            ? '<span class="text-muted">Kelola manual</span>'
            : isSuspended
              ? `<button class="btn btn--outline btn--sm" data-reactivate="${escapeHtml(user.id)}">Aktifkan</button>`
              : `<div class="flex gap-1" style="flex-wrap:wrap">
                  <button class="btn btn--outline btn--sm" data-warn="${escapeHtml(user.id)}">Peringatkan</button>
                  <button class="btn btn--outline btn--sm" data-suspend="${escapeHtml(user.id)}" style="color:var(--color-danger)">Suspend 7 hari</button>
                </div>`;
        return `
          <tr>
            <td><strong>${escapeHtml(user.name)}</strong><br><span class="text-muted">${escapeHtml(user.email)}</span>${user.merchant?.businessName ? `<br><span class="text-muted">${escapeHtml(user.merchant.businessName)}</span>` : ''}</td>
            <td>${role}</td>
            <td><span class="badge ${isSuspended ? 'badge--danger' : 'badge--success'}">${isSuspended ? `Suspend sampai ${formatDate(user.suspensionEndsAt)}` : 'Aktif'}</span></td>
            <td>${user.warningCount || 0}</td>
            <td>${actionButtons}${details ? `<details class="mt-2"><summary>Riwayat</summary><ul style="padding-left:18px">${details}</ul></details>` : ''}</td>
          </tr>
        `;
      })
      .join('');

    body.querySelectorAll('[data-warn]').forEach((button) => {
      button.addEventListener('click', () => moderateUser(button, 'warning'));
    });
    body.querySelectorAll('[data-suspend]').forEach((button) => {
      button.addEventListener('click', () => moderateUser(button, 'suspension'));
    });
    body.querySelectorAll('[data-reactivate]').forEach((button) => {
      button.addEventListener('click', () => reactivateUser(button));
    });
  } catch (error) {
    usersLoadStatus = 'error';
    updateAdminMetrics();
    body.innerHTML = `<tr><td colspan="5" class="text-center text-danger">${escapeHtml(error.message)}</td></tr>`;
  }
}

async function moderateUser(button, type) {
  const reason = window.prompt(type === 'warning' ? 'Alasan peringatan:' : 'Alasan suspend 7 hari:');
  if (!reason?.trim()) return;
  button.disabled = true;
  try {
    const action = type === 'warning' ? adminApi.warn : adminApi.suspend;
    await action(button.dataset[type === 'warning' ? 'warn' : 'suspend'], reason.trim());
    showToast(type === 'warning' ? 'Peringatan dicatat' : 'Akun disuspend selama 7 hari', 'success');
    await loadUsers();
  } catch (error) {
    showToast(error.message || 'Gagal mencatat moderasi', 'error');
    button.disabled = false;
  }
}

async function reactivateUser(button) {
  const reason = window.prompt('Alasan mengaktifkan kembali akun:');
  if (!reason?.trim()) return;
  button.disabled = true;
  try {
    await adminApi.reactivate(button.dataset.reactivate, reason.trim());
    showToast('Akun diaktifkan kembali', 'success');
    await loadUsers();
  } catch (error) {
    showToast(error.message || 'Gagal mengaktifkan akun', 'error');
    button.disabled = false;
  }
}

async function loadMerchants() {
  const body = document.getElementById('admin-merchants');
  body.innerHTML = '<tr><td colspan="5" class="text-center text-muted">Memuat…</td></tr>';
  merchantsLoadStatus = 'loading';
  updateAdminMetrics();
  try {
    const { data } = await adminApi.merchants();
    merchants = data || [];
    merchantsLoadStatus = 'ready';
    updateAdminMetrics();
    body.innerHTML = merchants
      .map(
        (merchant) => `
          <tr>
            <td>${escapeHtml(merchant.businessName)}</td>
            <td>${escapeHtml(merchant.city)}</td>
            <td>${escapeHtml(merchant.category)}</td>
            <td><span class="badge ${merchant.verified ? 'badge--success' : 'badge--warning'}">${merchant.verified ? 'Terverifikasi' : 'Belum diverifikasi'}</span></td>
            <td><button class="btn btn--outline btn--sm" data-verify-merchant="${escapeHtml(merchant.id)}" data-value="${!merchant.verified}">${merchant.verified ? 'Cabut verifikasi' : 'Verifikasi'}</button></td>
          </tr>
        `
      )
      .join('');
    body.querySelectorAll('[data-verify-merchant]').forEach((button) => {
      button.addEventListener('click', async () => {
        button.disabled = true;
        try {
          await adminApi.verifyMerchant(button.dataset.verifyMerchant, button.dataset.value === 'true');
          await loadMerchants();
        } catch (error) {
          showToast(error.message || 'Gagal mengubah status toko', 'error');
          button.disabled = false;
        }
      });
    });
  } catch (error) {
    merchantsLoadStatus = 'error';
    updateAdminMetrics();
    body.innerHTML = `<tr><td colspan="5" class="text-center text-danger">${escapeHtml(error.message)}</td></tr>`;
  }
}
