import { renderNavbar } from '../../components/navbar.js';
import { adminApi } from '../../lib/api.js';
import { requireAuth } from '../../lib/auth.js';
import { showToast } from '../../components/ui.js';

if (requireAuth(['admin'])) {
  renderNavbar('admin');
  document.getElementById('btn-refresh-users').addEventListener('click', loadUsers);
  document.getElementById('btn-refresh-merchants').addEventListener('click', loadMerchants);
  loadAdmin();
}

let users = [];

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
  try {
    const { data } = await adminApi.users();
    users = data || [];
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
  try {
    const { data } = await adminApi.merchants();
    body.innerHTML = data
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
    body.innerHTML = `<tr><td colspan="5" class="text-center text-danger">${escapeHtml(error.message)}</td></tr>`;
  }
}
