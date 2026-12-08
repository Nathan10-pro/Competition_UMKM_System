import { renderNavbar } from '../../components/navbar.js';
import { cashflowApi, curationApi } from '../../lib/api.js';
import { isLoggedIn, getRole, formatCurrency } from '../../lib/auth.js';
import { showToast } from '../../components/ui.js';

renderNavbar('reports');

async function loadMerchantReport() {
  if (getRole() === 'curator') return;

  if (!isLoggedIn() || getRole() !== 'merchant') {
    document.getElementById('merchant-only-note').style.display = 'block';
    document.getElementById('r-income').textContent = '–';
    document.getElementById('r-expense').textContent = '–';
    document.getElementById('r-balance').textContent = '–';
    document.getElementById('r-count').textContent = '–';
    document.getElementById('cashflow-body').innerHTML =
      '<tr><td colspan="5" class="text-center text-muted">Login sebagai merchant untuk melihat laporan</td></tr>';
    return;
  }

  try {
    const { data: summary } = await cashflowApi.summary();
    document.getElementById('r-income').textContent = formatCurrency(summary.income);
    document.getElementById('r-expense').textContent = formatCurrency(summary.expense);
    document.getElementById('r-balance').textContent = formatCurrency(summary.balance);
    document.getElementById('r-count').textContent = summary.totalTransactions;

    const { data: items } = await cashflowApi.list();
    const tbody = document.getElementById('cashflow-body');
    if (!items.length) {
      tbody.innerHTML = '<tr><td colspan="5" class="text-center text-muted">Belum ada data</td></tr>';
      return;
    }

    tbody.innerHTML = items
      .map(
        (c) => `
      <tr>
        <td>${new Date(c.createdAt).toLocaleDateString('id-ID')}</td>
        <td><span class="badge ${c.type === 'income' ? 'badge--success' : 'badge--danger'}">${c.type === 'income' ? 'Masuk' : 'Keluar'}</span></td>
        <td>${escapeHtml(c.category)}</td>
        <td>${escapeHtml(c.description)}</td>
        <td class="font-medium" style="color:${c.type === 'income' ? 'var(--color-success)' : 'var(--color-danger)'}">
          ${c.type === 'income' ? '+' : '−'}${formatCurrency(c.amount)}
        </td>
      </tr>
    `
      )
      .join('');
  } catch (err) {
    showToast(err.message, 'error');
  }
}

async function loadCuration() {
  if (getRole() !== 'curator') return;

  document.getElementById('curation-section').style.display = 'block';
  try {
    const { data } = await curationApi.merchants();
    const tbody = document.getElementById('curation-body');
    tbody.innerHTML = data
      .map(
        (m) => `
      <tr>
        <td class="font-medium">${escapeHtml(m.businessName)}</td>
        <td>${escapeHtml(m.city)}</td>
        <td>${escapeHtml(m.category)}</td>
        <td>
          <span class="badge ${m.verified ? 'badge--success' : 'badge--warning'}">
            ${m.verified ? 'Terverifikasi' : 'Belum'}
          </span>
        </td>
        <td>
          <button class="btn btn--sm ${m.verified ? 'btn--outline' : 'btn--primary'}" data-verify="${m.id}" data-val="${!m.verified}">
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
          showToast('Status diperbarui', 'success');
          loadCuration();
        } catch (err) {
          showToast(err.message, 'error');
        }
      });
    });
  } catch (err) {
    showToast(err.message, 'error');
  }
}

function escapeHtml(s) {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

loadMerchantReport();
loadCuration();
