import { renderNavbar } from '../../components/navbar.js';
import { authApi } from '../../lib/api.js';
import { saveSession, isLoggedIn, getRole } from '../../lib/auth.js';
import { showToast } from '../../components/ui.js';
import {
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut,
} from '../../lib/firebase.js';

renderNavbar();

function landingPageForRole(role) {
  if (role === 'merchant') return '/umkm.html';
  if (role === 'curator') return '/reports.html';
  return '/';
}

if (isLoggedIn()) {
  window.location.href = landingPageForRole(getRole());
}

const form = document.getElementById('login-form');
const errorEl = document.getElementById('form-error');
const btn = document.getElementById('btn-submit');
const resetBtn = document.getElementById('btn-reset');

function authErrorMessage(error) {
  if (error.code === 'auth/invalid-credential') return 'Email atau password salah';
  if (error.code === 'auth/too-many-requests') return 'Terlalu banyak percobaan. Coba lagi nanti.';
  if (error.code === 'auth/user-disabled') return 'Akun ini dinonaktifkan';
  return error.message || 'Gagal masuk';
}

resetBtn.addEventListener('click', async () => {
  errorEl.style.display = 'none';
  const email = document.getElementById('email').value.trim();
  if (!email) {
    errorEl.textContent = 'Masukkan email terlebih dahulu untuk reset password';
    errorEl.style.display = 'block';
    return;
  }

  resetBtn.disabled = true;
  try {
    await sendPasswordResetEmail(email);
    showToast('Link reset password telah dikirim ke email Anda', 'success');
  } catch (error) {
    errorEl.textContent = authErrorMessage(error);
    errorEl.style.display = 'block';
  } finally {
    resetBtn.disabled = false;
  }
});

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  errorEl.style.display = 'none';
  btn.disabled = true;
  btn.textContent = 'Memproses…';

  try {
    const credential = await signInWithEmailAndPassword(
      document.getElementById('email').value.trim(),
      document.getElementById('password').value
    );
    if (!credential.user.emailVerified) {
      try {
        await sendEmailVerification(credential.user);
      } finally {
        await signOut();
      }
      throw new Error('Email belum diverifikasi. Link verifikasi baru telah dikirim.');
    }

    await credential.user.getIdToken(true);
    const { user } = await authApi.login();
    saveSession(user);
    showToast('Berhasil masuk!', 'success');
    setTimeout(() => {
      window.location.href = landingPageForRole(user.role);
    }, 400);
  } catch (err) {
    errorEl.textContent = authErrorMessage(err);
    errorEl.style.display = 'block';
    btn.disabled = false;
    btn.textContent = 'Masuk';
  }
});
