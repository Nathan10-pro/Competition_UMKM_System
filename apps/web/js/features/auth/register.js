import { renderNavbar } from '../../components/navbar.js';
import { authApi } from '../../lib/api.js';
import { isLoggedIn, saveSession } from '../../lib/auth.js';
import { showToast } from '../../components/ui.js';
import { CITIES, searchCities } from '../../lib/cities.js';
import {
  createUserWithEmailAndPassword,
  deleteUser,
  updateProfile,
} from '../../lib/firebase.js';

renderNavbar();

if (isLoggedIn()) {
  window.location.href = '/';
}

// ===== Wizard: peran -> akun -> (UMKM) kategori -> (UMKM) nama usaha + kota =====
const $ = (id) => document.getElementById(id);
const roleInput = $('role');
const form = $('register-form');
const errorEl = $('form-error');
const btn = $('btn-submit');
const btnLabel = btn.querySelector('.auth-submit__label');
const backBtn = $('btn-back');
const title = $('auth-title');
const subtitle = $('auth-sub');
const stepsEl = $('reg-steps');
const progressEl = $('reg-progress');
const switchNav = document.querySelector('.auth-switch');
const passwordInput = $('password');
const categoryInput = $('category');
const otherField = $('cat-other');
const otherInput = $('category-other');

const panels = {
  role: $('step-role'),
  account: $('step-account'),
  category: $('step-category'),
  business: $('step-business'),
};
const FLOW = {
  buyer: ['role', 'account'],
  merchant: ['role', 'account', 'category', 'business'],
};
const COPY = {
  role: ['Daftar sebagai?', 'Gabung dan mulai tumbuh bersama KaryaLoka.'],
  account: ['Buat akunmu', 'Isi data akunmu.'],
  category: ['Apa jenis usahamu?', 'Pilih kategori yang paling cocok.'],
  business: ['Tentang usahamu', 'Isi nama usaha dan kotamu.'],
};
const PASSWORD_MSG = 'Password minimal 10 karakter dan harus memuat huruf besar, huruf kecil, serta angka';
const reduceMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const flow = () => (roleInput.value === 'merchant' ? FLOW.merchant : FLOW.buyer);
let idx = 0;                // posisi langkah yang sedang tampil
let currentName = 'role';
let busy = false;           // true saat mengirim ke server
const isLast = () => idx === flow().length - 1;

function updateButton() {
  btnLabel.textContent = isLast() ? 'Daftar' : 'Lanjut';
}

// Judul, tombol Kembali, tab Masuk/Daftar, dan progres mengikuti langkah.
function renderChrome() {
  const steps = flow();
  const name = steps[idx];
  title.textContent = COPY[name][0];
  subtitle.textContent = idx === 0 ? COPY[name][1] : `Langkah ${idx + 1} dari ${steps.length}. ${COPY[name][1]}`;
  backBtn.hidden = idx === 0;
  switchNav.hidden = idx > 0;
  progressEl.classList.toggle('is-off', idx === 0);
  const total = steps.length - 1;
  if (progressEl.children.length !== total) {
    progressEl.replaceChildren(...Array.from({ length: total }, () => document.createElement('i')));
  }
  [...progressEl.children].forEach((seg, i) => seg.classList.toggle('is-done', i < idx));
  updateButton();
}

// Pindah langkah: yang lama bergeser keluar, yang baru masuk, tinggi kotak ikut halus.
let queue = Promise.resolve();
const goTo = (target, dir) => (queue = queue.then(() => transition(target, dir)));

async function transition(target, dir) {
  const name = flow()[target];
  if (!name) return;
  idx = target;
  if (name === currentName) { renderChrome(); return; }

  const fromEl = panels[currentName];
  const toEl = panels[name];
  errorEl.hidden = true;
  document.activeElement?.blur?.();

  if (reduceMotion()) {
    fromEl.hidden = true; toEl.hidden = false; currentName = name;
    renderChrome(); title.focus();
    return;
  }

  const h0 = stepsEl.offsetHeight;
  stepsEl.classList.add('is-moving');
  const out = fromEl.animate(
    [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: `translateX(${-dir * 28}px)` }],
    { duration: 150, easing: 'ease-in', fill: 'forwards' }
  );
  await out.finished;
  fromEl.hidden = true;
  out.cancel();
  toEl.hidden = false;
  currentName = name;
  renderChrome();
  const h1 = stepsEl.offsetHeight;

  const ease = 'cubic-bezier(0.22, 1, 0.36, 1)';
  const runs = [toEl.animate(
    [{ opacity: 0, transform: `translateX(${dir * 28}px)` }, { opacity: 1, transform: 'none' }],
    { duration: 320, easing: ease }
  )];
  if (h0 !== h1) runs.push(stepsEl.animate([{ height: `${h0}px` }, { height: `${h1}px` }], { duration: 320, easing: ease }));
  await Promise.all(runs.map((a) => a.finished)).catch(() => {});
  stepsEl.classList.remove('is-moving');
  title.focus();
}

// Riwayat browser: tombol Kembali (browser atau di kotak) mundur satu langkah.
history.replaceState({ idx: 0 }, '');
function forward() {
  history.pushState({ idx: idx + 1 }, '');
  goTo(idx + 1, 1);
}
window.addEventListener('popstate', (e) => {
  errorEl.hidden = true;
  const target = Math.min(e.state?.idx ?? 0, flow().length - 1);
  goTo(target, target > idx ? 1 : -1);
});
backBtn.addEventListener('click', () => history.back());

// ===== Peran =====
document.querySelectorAll('input[name="role"]').forEach((radio) => {
  radio.addEventListener('change', () => {
    document.querySelectorAll('.role-option').forEach((o) => {
      o.classList.toggle('is-selected', Boolean(o.querySelector('input[name="role"]')?.checked));
    });
    roleInput.value = radio.value;
    renderChrome();
  });
});

// ===== Kategori usaha: kotak pilihan + "Lainnya" menulis sendiri =====
let otherOpen = false;
let otherAnim = null;

function toggleOther(show) {
  if (show === otherOpen) return;
  otherOpen = show;
  otherAnim?.cancel();
  if (show) {
    otherField.hidden = false;
    const h = otherField.offsetHeight;
    if (!reduceMotion()) {
      otherAnim = otherField.animate([
        { height: '0px', opacity: 0 },
        { height: `${h * 1.12}px`, opacity: 1, offset: 0.55 },
        { height: `${h * 0.98}px`, opacity: 1, offset: 0.78 },
        { height: `${h}px`, opacity: 1 },
      ], { duration: 480, easing: 'cubic-bezier(0.3, 0.7, 0.4, 1)' });
    }
    otherInput.focus({ preventScroll: true });
  } else if (reduceMotion()) {
    otherField.hidden = true;
  } else {
    const h = otherField.offsetHeight;
    const a = otherField.animate(
      [{ height: `${h}px`, opacity: 1 }, { height: '0px', opacity: 0 }],
      { duration: 240, easing: 'cubic-bezier(0.4, 0, 0.2, 1)' }
    );
    otherAnim = a;
    a.onfinish = () => { if (!otherOpen) otherField.hidden = true; };
  }
}

document.querySelectorAll('input[name="category-choice"]').forEach((radio) => {
  radio.addEventListener('change', () => {
    const other = radio.value === 'Lainnya';
    categoryInput.value = other ? otherInput.value.trim() : radio.value;
    errorEl.hidden = true;
    toggleOther(other);
  });
});
otherInput.addEventListener('input', () => { categoryInput.value = otherInput.value.trim(); });

const businessInput = document.getElementById('businessName');
const cityInput = document.getElementById('city');
const cityList = document.getElementById('city-list');
let activeCity = -1;

function closeCities() {
  cityList.hidden = true;
  cityInput.setAttribute('aria-expanded', 'false');
  cityInput.removeAttribute('aria-activedescendant');
  activeCity = -1;
}

// Hanya nama dari daftar yang diterima.
function checkCity() {
  cityInput.setCustomValidity(
    !cityInput.value || CITIES.includes(cityInput.value) ? '' : 'Pilih kota atau kabupaten dari daftar saran.'
  );
}

function pickCity(name) {
  cityInput.value = name;
  checkCity();
  closeCities();
}

cityInput.addEventListener('input', () => {
  checkCity();
  closeCities();
  const found = searchCities(cityInput.value);
  // Tidak ada saran: biarkan isi daftar lama, supaya terlihat saat menutup dengan animasi.
  if (!found.length) return;
  cityList.replaceChildren(
    ...found.map((name, i) => {
      const li = document.createElement('li');
      li.id = `city-option-${i}`;
      li.setAttribute('role', 'option');
      li.textContent = name;
      // preventDefault agar input tidak blur sebelum pilihan masuk
      li.addEventListener('pointerdown', (e) => e.preventDefault());
      li.addEventListener('click', () => pickCity(name));
      return li;
    })
  );
  cityList.scrollTop = 0;
  cityList.hidden = false;
  cityInput.setAttribute('aria-expanded', 'true');
  cityList.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
});

cityInput.addEventListener('keydown', (e) => {
  const items = [...cityList.children];
  if (cityList.hidden) return;
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    const move = e.key === 'ArrowDown' ? 1 : -1;
    activeCity = activeCity < 0 && move < 0 ? items.length - 1 : (activeCity + move + items.length) % items.length;
    items.forEach((li, i) => li.setAttribute('aria-selected', String(i === activeCity)));
    cityInput.setAttribute('aria-activedescendant', items[activeCity].id);
    items[activeCity].scrollIntoView({ block: 'nearest' });
  } else if (e.key === 'Enter') {
    e.preventDefault();
    pickCity(items[Math.max(activeCity, 0)].textContent);
  } else if (e.key === 'Escape') {
    closeCities();
  }
});
cityInput.addEventListener('blur', closeCities);


// ===== Password =====
const togglePassword = $('toggle-password');
togglePassword.addEventListener('click', () => {
  const show = passwordInput.type === 'password';
  passwordInput.type = show ? 'text' : 'password';
  togglePassword.setAttribute('aria-pressed', String(show));
  togglePassword.setAttribute('aria-label', show ? 'Sembunyikan password' : 'Tampilkan password');
});

const AUTH_ERRORS = {
  'auth/email-already-in-use': 'Email ini sudah terdaftar. Silakan masuk.',
  'auth/invalid-email': 'Format email tidak valid.',
  'auth/weak-password': 'Password terlalu lemah.',
  'auth/network-request-failed': 'Koneksi bermasalah. Cek internetmu lalu coba lagi.',
  'auth/too-many-requests': 'Terlalu banyak percobaan. Coba lagi nanti.',
};

form.addEventListener('input', () => { errorEl.hidden = true; });

const passwordOk = (v) => v.length >= 10 && /[a-z]/.test(v) && /[A-Z]/.test(v) && /\d/.test(v);

function fail(message, field) {
  errorEl.textContent = message;
  errorEl.hidden = false;
  field?.focus();
  return false;
}

// Cek hanya kolom di langkah yang sedang tampil.
function validateStep(name) {
  errorEl.hidden = true;
  if (name === 'category') {
    if (categoryInput.value) return true;
    const other = document.querySelector('input[name="category-choice"]:checked')?.value === 'Lainnya';
    return other ? fail('Tulis kategori usahamu.', otherInput) : fail('Pilih kategori usahamu.');
  }
  for (const field of panels[name].querySelectorAll('input:not([type="radio"]):not([type="hidden"])')) {
    if (!field.checkValidity()) { field.reportValidity(); return false; }
  }
  if (name === 'account' && !passwordOk(passwordInput.value)) return fail(PASSWORD_MSG, passwordInput);
  return true;
}

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (busy) return;
  if (!validateStep(flow()[idx])) return;
  if (!isLast()) { forward(); return; }

  busy = true;
  btn.disabled = true;
  btnLabel.textContent = 'Memproses…';

  const role = form.querySelector('input[name="role"]:checked').value;
  const body = {
    name: document.getElementById('name').value.trim(),
    email: document.getElementById('email').value.trim(),
    password: document.getElementById('password').value,
    role,
  };

  if (role === 'merchant') {
    body.businessName = document.getElementById('businessName').value.trim();
    body.city = cityInput.value;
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
    let registered;
    try {
      await updateProfile(credential.user, { displayName: body.name });
      await credential.user.getIdToken(true);
      registered = await authApi.register({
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

    saveSession(registered.user);
    showToast('Akun berhasil dibuat! Selamat datang.', 'success');
    setTimeout(() => {
      window.location.href = registered.user.role === 'merchant' ? './umkm.html' : './index.html';
    }, 400);
  } catch (err) {
    let msg = AUTH_ERRORS[err.code] || err.message || 'Gagal mendaftar';
    if (err.details) {
      msg = err.details.map((d) => d.message).join(', ');
    }
    errorEl.textContent = msg;
    errorEl.hidden = false;
    btn.disabled = false;
    busy = false;
    updateButton();
    // Masalah email ada di langkah akun, jadi bawa pengguna kembali ke sana.
    if (idx > 1 && ['auth/email-already-in-use', 'auth/invalid-email'].includes(err.code)) {
      history.go(-(idx - 1));
      window.addEventListener('popstate', () => { errorEl.hidden = false; }, { once: true });
    }
  }
});
