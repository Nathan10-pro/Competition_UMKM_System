import { renderNavbar } from '../../components/navbar.js';
import { authApi } from '../../lib/api.js';
import { saveSession, isLoggedIn } from '../../lib/auth.js';
import { showToast } from '../../components/ui.js';

renderNavbar();

if (isLoggedIn()) {
  window.location.href = '/';
}

// Role selector
const roleInput = document.getElementById('role');
const merchantFields = document.getElementById('merchant-fields');

document.querySelectorAll('.role-option').forEach((opt) => {
  opt.addEventListener('click', () => {
    document.querySelectorAll('.role-option').forEach((o) => o.classList.remove('is-selected'));
    opt.classList.add('is-selected');
    roleInput.value = opt.dataset.role;
    merchantFields.style.display = opt.dataset.role === 'merchant' ? 'block' : 'none';
  });
});

const form = document.getElementById('register-form');
const errorEl = document.getElementById('form-error');
const btn = document.getElementById('btn-submit');

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  errorEl.style.display = 'none';
  btn.disabled = true;
  btn.textContent = 'Memproses…';

  const role = roleInput.value;
  const body = {
    name: document.getElementById('name').value.trim(),
    email: document.getElementById('email').value.trim(),
    password: document.getElementById('password').value,
    role,
  };

  if (role === 'merchant') {
    body.businessName = document.getElementById('businessName').value.trim();
    body.city = document.getElementById('city').value.trim();
    body.category = document.getElementById('category').value;
  }

  try {
    const { user, token } = await authApi.register(body);
    saveSession(token, user);
    showToast('Akun berhasil dibuat!', 'success');
    setTimeout(() => {
      window.location.href = user.role === 'merchant' ? '/umkm.html' : '/';
    }, 400);
  } catch (err) {
    let msg = err.message || 'Gagal mendaftar';
    if (err.details) {
      msg = err.details.map((d) => d.message).join(', ');
    }
    errorEl.textContent = msg;
    errorEl.style.display = 'block';
    btn.disabled = false;
    btn.textContent = 'Daftar';
  }
});
