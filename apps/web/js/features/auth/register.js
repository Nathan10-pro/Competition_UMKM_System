import { renderNavbar } from '../../components/navbar.js';
import { authApi } from '../../lib/api.js';
import { isLoggedIn } from '../../lib/auth.js';
import { showToast } from '../../components/ui.js';
import {
  createUserWithEmailAndPassword,
  deleteUser,
  sendEmailVerification,
  signOut,
  updateProfile,
} from '../../lib/firebase.js';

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
    if (
      body.password.length < 10 ||
      !/[a-z]/.test(body.password) ||
      !/[A-Z]/.test(body.password) ||
      !/\d/.test(body.password)
    ) {
      throw new Error('Password minimal 10 karakter dan harus memuat huruf besar, huruf kecil, serta angka');
    }

    const credential = await createUserWithEmailAndPassword(body.email, body.password);
    try {
      await updateProfile(credential.user, { displayName: body.name });
      await authApi.register({
        name: body.name,
        role: body.role,
        businessName: body.businessName,
        city: body.city,
        category: body.category,
      });
    } catch (error) {
      try {
        await deleteUser(credential.user);
      } catch (cleanupError) {
        error.message = `${error.message}. Akun Firebase belum berhasil dibersihkan: ${cleanupError.message}`;
      }
      throw error;
    }

    let verificationError;
    try {
      await sendEmailVerification(credential.user);
    } catch (error) {
      verificationError = error;
    }
    await signOut();
    if (verificationError) {
      throw new Error(
        `Akun berhasil dibuat, tetapi email verifikasi belum terkirim. Masuk untuk mencoba kirim ulang. ${verificationError.message}`
      );
    }
    showToast('Akun dibuat. Verifikasi email Anda sebelum masuk.', 'success');
    setTimeout(() => {
      window.location.href = '/login.html';
    }, 1800);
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
