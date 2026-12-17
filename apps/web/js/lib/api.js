import { getIdToken } from './firebase.js';

const API_BASE = window.location.port === '5173'
  ? `${window.location.protocol}//${window.location.hostname}:4000/api`
  : `${window.location.origin}/api`;

export async function api(path, options = {}) {
  const headers = {
    'Content-Type': 'application/json',
    ...options.headers,
  };

  const token = await getIdToken();
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers,
  });

  const data = await res.json().catch(() => ({}));

  if (!res.ok) {
    const error = new Error(data.error || `HTTP ${res.status}`);
    error.status = res.status;
    error.details = data.details;
    error.code = data.code;
    error.suspensionEndsAt = data.suspensionEndsAt;
    throw error;
  }

  return data;
}

export const authApi = {
  register: (body) => api('/auth/register', { method: 'POST', body: JSON.stringify(body) }),
  login: () => api('/auth/login', { method: 'POST' }),
  me: () => api('/auth/me'),
  logout: () => api('/auth/logout', { method: 'POST' }),
};

export const productsApi = {
  list: (params = {}) => {
    const qs = new URLSearchParams(params).toString();
    return api(`/products${qs ? '?' + qs : ''}`);
  },
  get: (id) => api(`/products/${id}`),
  create: (body) => api('/products', { method: 'POST', body: JSON.stringify(body) }),
  update: (id, body) => api(`/products/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  remove: (id) => api(`/products/${id}`, { method: 'DELETE' }),
  adjustStock: (id, delta) =>
    api(`/products/${id}/stock`, { method: 'POST', body: JSON.stringify({ delta }) }),
  uploadImage: (body) =>
    api('/products/upload-image', { method: 'POST', body: JSON.stringify(body) }),
};

export const ordersApi = {
  list: (params = {}) => {
    const qs = new URLSearchParams(params).toString();
    return api(`/orders${qs ? '?' + qs : ''}`);
  },
  get: (id) => api(`/orders/${id}`),
  create: (body) => api('/orders', { method: 'POST', body: JSON.stringify(body) }),
  paymentStatus: (id) => api(`/orders/${encodeURIComponent(id)}/payment-status`),
  reconcilePayment: (id) =>
    api(`/orders/${encodeURIComponent(id)}/reconcile-payment`, { method: 'POST' }),
  regenerateQris: (id) =>
    api(`/orders/${encodeURIComponent(id)}/regenerate-qris`, { method: 'POST' }),
  createPos: (body) => api('/orders/pos', { method: 'POST', body: JSON.stringify(body) }),
  settleDebt: (id, body = {}) =>
    api(`/orders/${encodeURIComponent(id)}/settle-debt`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  updateStatus: (id, status, reason = '') =>
    api(`/orders/${encodeURIComponent(id)}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status, ...(reason ? { reason } : {}) }),
    }),
  confirmPayment: (id) =>
    api(`/orders/${encodeURIComponent(id)}/confirm-payment`, { method: 'POST' }),
};

export const adminApi = {
  users: () => api('/admin/users'),
  warn: (id, reason) =>
    api(`/admin/users/${encodeURIComponent(id)}/warning`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    }),
  suspend: (id, reason) =>
    api(`/admin/users/${encodeURIComponent(id)}/suspend`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    }),
  reactivate: (id, reason) =>
    api(`/admin/users/${encodeURIComponent(id)}/reactivate`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    }),
  merchants: () => api('/curation/merchants'),
  verifyMerchant: (id, verified) =>
    api(`/curation/merchants/${encodeURIComponent(id)}/verify`, {
      method: 'PATCH',
      body: JSON.stringify({ verified }),
    }),
};

export const paymentsApi = {
  simulate: (orderId, action) =>
    api(`/payments/simulate/${encodeURIComponent(orderId)}`, {
      method: 'POST',
      body: JSON.stringify({ action }),
    }),
};

export const cashflowApi = {
  impact: () => api('/cashflow/impact'),
  list: (params = {}) => {
    const qs = new URLSearchParams(params).toString();
    return api(`/cashflow${qs ? '?' + qs : ''}`);
  },
  summary: () => api('/cashflow/summary'),
  create: (body) => api('/cashflow', { method: 'POST', body: JSON.stringify(body) }),
  remove: (id) => api(`/cashflow/${id}`, { method: 'DELETE' }),
};

export const reportsApi = {
  impact: () => api('/reports/impact'),
};

export const collabApi = {
  list: (params = {}) => {
    const qs = new URLSearchParams(params).toString();
    return api(`/collaboration${qs ? '?' + qs : ''}`);
  },
  get: (id) => api(`/collaboration/${id}`),
  partners: () => api('/collaboration/partners'),
  create: (body) => api('/collaboration', { method: 'POST', body: JSON.stringify(body) }),
  updateStatus: (id, status) =>
    api(`/collaboration/${id}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    }),
};

export const merchantsApi = {
  list: (params = {}) => {
    const qs = new URLSearchParams(params).toString();
    return api(`/merchants${qs ? '?' + qs : ''}`);
  },
  get: (id) => api(`/merchants/${encodeURIComponent(id)}`),
  paymentProfile: () => api('/merchants/me/payment-profile'),
  updatePaymentProfile: (body) =>
    api('/merchants/me/payment-profile', { method: 'PUT', body: JSON.stringify(body) }),
};

export const curationApi = {
  merchants: () => api('/curation/merchants'),
  verify: (id, verified) =>
    api(`/curation/merchants/${id}/verify`, {
      method: 'PATCH',
      body: JSON.stringify({ verified }),
    }),
  users: () => api('/curation/users'),
  updateUserRole: (id, role) =>
    api(`/curation/users/${encodeURIComponent(id)}/role`, {
      method: 'PATCH',
      body: JSON.stringify({ role }),
    }),
};
