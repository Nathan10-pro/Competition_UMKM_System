const TOKEN_KEY = 'karyaloka_token';
const USER_KEY = 'karyaloka_user';

export function saveSession(token, user) {
  localStorage.setItem(TOKEN_KEY, token);
  localStorage.setItem(USER_KEY, JSON.stringify(user));
}

export function clearSession() {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
}

export function getToken() {
  return localStorage.getItem(TOKEN_KEY);
}

export function getUser() {
  try {
    return JSON.parse(localStorage.getItem(USER_KEY));
  } catch {
    return null;
  }
}

export function isLoggedIn() {
  return Boolean(getToken());
}

export function getRole() {
  return getUser()?.role || null;
}

export function requireAuth(roles = []) {
  if (!isLoggedIn()) {
    window.location.href = '/login.html';
    return false;
  }
  if (roles.length && !roles.includes(getRole())) {
    window.location.href = '/';
    return false;
  }
  return true;
}

export function logout() {
  clearSession();
  window.location.href = '/login.html';
}

export function formatCurrency(n) {
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    minimumFractionDigits: 0,
  }).format(n || 0);
}
