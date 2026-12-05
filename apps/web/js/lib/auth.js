const USER_KEY = 'karyaloka_user';
const WEB_BASE = new URL('../../', import.meta.url);

function webPage(file) {
  return new URL(file, WEB_BASE).pathname;
}

export function saveSession(user) {
  localStorage.setItem(USER_KEY, JSON.stringify(user));
}

export function clearSession() {
  localStorage.removeItem(USER_KEY);
}

export function getUser() {
  try {
    return JSON.parse(localStorage.getItem(USER_KEY));
  } catch {
    return null;
  }
}

export function isLoggedIn() {
  return Boolean(getUser());
}

export function getRole() {
  return getUser()?.role || null;
}

export function requireAuth(roles = []) {
  if (!isLoggedIn()) {
    window.location.href = webPage('login.html');
    return false;
  }
  if (roles.length && !roles.includes(getRole())) {
    window.location.href = webPage('index.html');
    return false;
  }
  return true;
}

export async function logout() {
  let revokeError;
  let signOutError;
  try {
    const { authApi } = await import('./api.js');
    await authApi.logout();
  } catch (error) {
    revokeError = error;
  }

  try {
    const { signOut } = await import('./firebase.js');
    await signOut();
  } catch (error) {
    signOutError = error;
  } finally {
    clearSession();
  }

  if (revokeError || signOutError) {
    window.alert(
      signOutError
        ? 'Sesi lokal tidak dapat diputus. Muat ulang halaman dan coba keluar lagi.'
        : 'Anda sudah keluar dari perangkat ini, tetapi server tidak dapat mencabut sesi di perangkat lain. ' +
          'Coba keluar lagi saat koneksi pulih.'
    );
  }
  window.location.href = webPage('login.html');
}

export function formatCurrency(n) {
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    minimumFractionDigits: 0,
  }).format(n || 0);
}
