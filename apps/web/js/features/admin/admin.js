import { renderNavbar } from '../../components/navbar.js';
import { curationApi, cashflowApi } from '../../lib/api.js';
import { requireAuth, formatCurrency, getUser } from '../../lib/auth.js';
import { showToast } from '../../components/ui.js';
import { escapeHtml } from '../../lib/stock-ui.js';

if (!requireAuth(['curator'])) throw new Error('auth required');

renderNavbar('admin');

const ROLE_LABELS = {
  buyer: 'Pembeli',
  merchant: 'UMKM',
  curator: 'Kurator / Admin',
};

const ROLE_BADGE = {
  buyer: 'badge--neutral',
  merchant: 'badge--info',
  curator: 'badge--primary',
};

let merchantsList = [];
let usersList = [];

document.querySelectorAll('#admin-tabs .hub-tab').forEach((tab) => {
  tab.addEventListener('click', () => {
    document.querySelectorAll('#admin-tabs .hub-tab').forEach((t) => t.classList.remove('is-active'));
    document.querySelectorAll('.hub-panel').forEach((p) => p.classList.remove('is-active'));
    tab.classList.add('is-active');
    document.getElementById(`panel-${tab.dataset.tab}`)?.classList.add('is-active');
  });
});

function renderMerchants() {
  const tbody = document.getElementById('admin-merchants-body');
  if (!tbody) return;

  if (!merchantsList.length) {
    tbody.innerHTML = '<tr><td colspan="5" class="text-center text-muted">Belum ada UMKM terdaftar</td></tr>';
    return;
  }

  tbody.innerHTML = merchantsList
    .map(
      (m) => `
    <tr>
      <td class="font-medium">${escapeHtml(m.businessName)}</td>
      <td>${escapeHtml(m.city || 'Indonesia')}</td>
      <td><span class="badge badge--neutral">${escapeHtml(m.category || 'Umum')}</span></td>
      <td>
        <span class="badge ${m.verified ? 'badge--success' : 'badge--warning'}">
          ${m.verified ? 'Terverifikasi' : 'Menunggu'}
        </span>
      </td>
      <td>
        <button type="button" class="btn btn--sm ${m.verified ? 'btn--outline' : 'btn--primary'}"
                data-verify="${escapeHtml(m.id)}" data-val="${!m.verified}">
          ${m.verified ? 'Cabut' : 'Verifikasi'}
        </button>
      </td>
    </tr>
  `
    )
    .join('');

  tbody.querySelectorAll('[data-verify]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      try {
        await curationApi.verify(btn.dataset.verify, btn.dataset.val === 'true');
        showToast('Status verifikasi UMKM diperbarui', 'success');
        await loadAdminData();
      } catch (err) {
        showToast(err.message || 'Gagal memperbarui status', 'error');
      }
    });
  });
}

function renderUsers() {
  const tbody = document.getElementById('admin-users-body');
  if (!tbody) return;

  if (!usersList.length) {
    tbody.innerHTML = '<tr><td colspan="4" class="text-center text-muted">Belum ada user</td></tr>';
    return;
  }

  const currentUid = getUser()?.id;

  tbody.innerHTML = usersList
    .map((u) => {
      const isSelf = u.id === currentUid;
      const role = u.role || 'buyer';
      const badgeCls = ROLE_BADGE[role] || 'badge--neutral';

      return `
      <tr>
        <td class="font-medium">
          ${escapeHtml(u.name || 'Pengguna')}
          ${isSelf ? '<span class="badge badge--info" style="margin-left:6px">Anda</span>' : ''}
        </td>
        <td>${escapeHtml(u.email || '')}</td>
        <td><span class="badge ${badgeCls}">${escapeHtml(ROLE_LABELS[role] || role)}</span></td>
        <td>
          <div class="flex items-center gap-2" style="flex-wrap:wrap">
            <select class="form-select" style="min-width:145px;height:34px" data-role-select="${escapeHtml(u.id)}" ${isSelf ? 'disabled' : ''}>
              <option value="buyer" ${role === 'buyer' ? 'selected' : ''}>Pembeli (buyer)</option>
              <option value="merchant" ${role === 'merchant' ? 'selected' : ''}>UMKM (merchant)</option>
              <option value="curator" ${role === 'curator' ? 'selected' : ''}>Admin (curator)</option>
            </select>
            <button type="button" class="btn btn--primary btn--sm" data-role-save="${escapeHtml(u.id)}" ${isSelf ? 'disabled' : ''}>
              Simpan
            </button>
          </div>
        </td>
      </tr>
    `;
    })
    .join('');

  tbody.querySelectorAll('[data-role-save]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const uid = btn.dataset.roleSave;
      const select = tbody.querySelector(`[data-role-select="${CSS.escape(uid)}"]`);
      if (!select) return;
      try {
        await curationApi.updateUserRole(uid, select.value);
        showToast('Role user diperbarui', 'success');
        await loadAdminData();
      } catch (err) {
        showToast(err.message || 'Gagal memperbarui role', 'error');
      }
    });
  });
}

async function loadAdminData() {
  try {
    const [merchantsRes, usersRes, impactRes] = await Promise.all([
      curationApi.merchants(),
      curationApi.users(),
      cashflowApi.impact(),
    ]);

    merchantsList = merchantsRes.data || [];
    usersList = usersRes.data || [];
    const impact = impactRes.data || {};

    const verifiedCount = merchantsList.filter((m) => m.verified).length;
    document.getElementById('adm-umkm').textContent = String(merchantsList.length);
    document.getElementById('adm-umkm-sub').textContent = `${verifiedCount} terverifikasi · ${merchantsList.length - verifiedCount} menunggu`;

    const curatorCount = usersList.filter((u) => u.role === 'curator').length;
    const merchantUserCount = usersList.filter((u) => u.role === 'merchant').length;
    document.getElementById('adm-users').textContent = String(usersList.length);
    document.getElementById('adm-users-sub').textContent = `${merchantUserCount} UMKM · ${curatorCount} Admin`;

    document.getElementById('adm-revenue').textContent = formatCurrency(impact.totalRevenue || 0);
    document.getElementById('adm-revenue-sub').textContent = `Laba bersih ${formatCurrency(impact.totalNetProfit ?? impact.totalProfit ?? 0)}`;

    document.getElementById('adm-orders').textContent = `${impact.totalOrders || 0}`;
    document.getElementById('adm-orders-sub').textContent = `${impact.totalProducts || 0} produk terdaftar`;

    renderMerchants();
    renderUsers();
  } catch (err) {
    showToast(err.message || 'Gagal memuat dashboard admin', 'error');
  }
}

loadAdminData();
