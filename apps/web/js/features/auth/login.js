import { renderNavbar } from '../../components/navbar.js';
import { authApi } from '../../lib/api.js';
import { saveSession, isLoggedIn } from '../../lib/auth.js';
import { showToast } from '../../components/ui.js';
import {
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
} from '../../lib/firebase.js';

renderNavbar();

if (isLoggedIn()) {
  window.location.href = './index.html';
}

const form = document.getElementById('login-form');
const errorEl = document.getElementById('form-error');
const btn = document.getElementById('btn-submit');
const resetBtn = document.getElementById('btn-reset');
const btnLabel = btn.querySelector('.auth-submit__label');
const emailInput = document.getElementById('email');
const passwordInput = document.getElementById('password');

function showError(message, invalid = []) {
  errorEl.textContent = message;
  errorEl.hidden = false;
  invalid.forEach((input) => {
    input.setAttribute('aria-invalid', 'true');
    input.setAttribute('aria-describedby', 'form-error');
  });
}

function clearError() {
  errorEl.hidden = true;
  form.classList.remove('is-shaking');
  [emailInput, passwordInput].forEach((input) => {
    input.removeAttribute('aria-invalid');
    input.removeAttribute('aria-describedby');
  });
}

form.addEventListener('input', clearError);
form.addEventListener('animationend', () => form.classList.remove('is-shaking'));

function authErrorMessage(error) {
  if (error.code === 'auth/invalid-credential') return 'Email atau password salah.';
  if (error.code === 'auth/too-many-requests') return 'Terlalu banyak percobaan. Coba lagi nanti.';
  if (error.code === 'auth/user-disabled') return 'Akun ini dinonaktifkan';
  if (error.code === 'auth/network-request-failed') return 'Koneksi bermasalah. Cek internetmu lalu coba lagi.';
  return error.message || 'Gagal masuk';
}

resetBtn.addEventListener('click', async () => {
  clearError();
  const email = document.getElementById('email').value.trim();
  if (!email) {
    showError('Masukkan email terlebih dahulu untuk reset password', [emailInput]);
    emailInput.focus();
    return;
  }

  resetBtn.disabled = true;
  try {
    await sendPasswordResetEmail(email);
    showToast('Link reset password telah dikirim ke email Anda', 'success');
  } catch (error) {
    showError(authErrorMessage(error));
  } finally {
    resetBtn.disabled = false;
  }
});

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  clearError();
  btn.disabled = true;
  btnLabel.textContent = 'Memproses…';

  try {
    const credential = await signInWithEmailAndPassword(
      document.getElementById('email').value.trim(),
      document.getElementById('password').value
    );

    await credential.user.getIdToken(true);
    const { user } = await authApi.login();
    saveSession(user);
    showToast('Berhasil masuk!', 'success');
    setTimeout(() => {
      if (user.role === 'merchant') {
        window.location.href = './umkm.html';
      } else if (user.role === 'curator') {
        window.location.href = './admin.html';
      } else {
        window.location.href = './index.html';
      }
    }, 400);
  } catch (err) {
    btn.disabled = false;
    btnLabel.textContent = 'Masuk';
    if (err.code !== 'auth/invalid-credential') {
      showError(authErrorMessage(err));
      return;
    }
    showError(authErrorMessage(err), [emailInput, passwordInput]);
    passwordInput.focus();
    passwordInput.select();
    requestAnimationFrame(() => form.classList.add('is-shaking'));
  }
});
