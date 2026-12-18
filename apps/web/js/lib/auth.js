const USER_KEY = 'karyaloka_user';
const MERCHANT_KEY = 'karyaloka_merchant';
const WEB_BASE = new URL('../../', import.meta.url);

export function webPage(file) {
  return new URL(file, WEB_BASE).pathname;
}

export function saveSession(user, merchant = null) {
  if (user) {
    localStorage.setItem(USER_KEY, JSON.stringify(user));
  }
  if (merchant) {
    localStorage.setItem(MERCHANT_KEY, JSON.stringify(merchant));
  }
}

export function clearSession() {
  localStorage.removeItem(USER_KEY);
  localStorage.removeItem(MERCHANT_KEY);
}

export function getUser() {
  try {
    return JSON.parse(localStorage.getItem(USER_KEY));
  } catch {
    return null;
  }
}

export function getMerchantProfile() {
  try {
    return JSON.parse(localStorage.getItem(MERCHANT_KEY));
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

export function getHomeForRole(role = getRole()) {
  if (role === 'merchant') return webPage('dashboard.html');
  if (role === 'admin' || role === 'curator') return webPage('admin.html');
  if (role === 'buyer') return webPage('market.html');
  return webPage('index.html');
}

export function redirectIfAuthenticated() {
  if (!isLoggedIn()) return false;
  const target = getHomeForRole(getRole());
  if (target && window.location.pathname !== target) {
    window.location.replace(target);
    return true;
  }
  return false;
}

/**
 * Mengambil nama personal pengguna yang bersih (bukan email, bukan null/undefined).
 */
export function resolveDisplayName(user = getUser(), firebaseUser = null) {
  const candidates = [
    user?.name,
    user?.displayName,
    firebaseUser?.displayName,
  ];

  for (const raw of candidates) {
    if (typeof raw !== 'string') continue;
    const trimmed = raw.trim();
    if (!trimmed) continue;
    if (trimmed === 'null' || trimmed === 'undefined') continue;
    if (trimmed.includes('@')) continue;
    return trimmed;
  }
  return '';
}

export async function syncCurrentUserProfile() {
  try {
    const [{ authApi }, { getFirebaseAuth }] = await Promise.all([
      import('./api.js'),
      import('./firebase.js'),
    ]);
    let firebaseUser = null;
    try {
      const auth = await getFirebaseAuth();
      firebaseUser = auth?.currentUser || null;
    } catch {
      firebaseUser = null;
    }
    const { user, merchant } = await authApi.me();
    if (user) {
      if (!user.name && firebaseUser?.displayName && !firebaseUser.displayName.includes('@')) {
        user.name = firebaseUser.displayName.trim();
      }
      saveSession(user, merchant || null);
      return { user, merchant: merchant || null, firebaseUser };
    }
  } catch {
    // Gunakan sesi yang ada jika sinkronisasi jaringan gagal
  }
  return { user: getUser(), merchant: getMerchantProfile(), firebaseUser: null };
}

export function requireAuth(roles = []) {
  if (!isLoggedIn()) {
    window.location.href = webPage('login.html');
    return false;
  }
  if (roles.length && !roles.includes(getRole())) {
    window.location.href = getHomeForRole(getRole());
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
  window.location.href = webPage('index.html');
}

export function formatCurrency(n) {
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    minimumFractionDigits: 0,
  }).format(n || 0);
}
