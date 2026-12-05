import { renderNavbar } from '../../components/navbar.js';
import { authApi } from '../../lib/api.js';
import { saveSession, isLoggedIn } from '../../lib/auth.js';
import { showToast } from '../../components/ui.js';

renderNavbar();

if (isLoggedIn()) {
  window.location.href = '/';
}

const form = document.getElementById('login-form');
const errorEl = document.getElementById('form-error');
const btn = document.getElementById('btn-submit');

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  errorEl.style.display = 'none';
  btn.disabled = true;
  btn.textContent = 'Memproses…';

  try {
    const { user, token } = await authApi.login({
      email: document.getElementById('email').value.trim(),
      password: document.getElementById('password').value,
    });
    saveSession(token, user);
    showToast('Berhasil masuk!', 'success');
    setTimeout(() => {
      window.location.href = user.role === 'merchant' ? '/umkm.html' : '/';
    }, 400);
  } catch (err) {
    errorEl.textContent = err.message || 'Gagal masuk';
    errorEl.style.display = 'block';
    btn.disabled = false;
    btn.textContent = 'Masuk';
  }
});
