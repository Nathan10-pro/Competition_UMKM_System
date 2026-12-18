import { createSign } from 'node:crypto';
import { nanoid } from 'nanoid';
import { normalizePrivateKey } from './private-key.js';

const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const FIRESTORE_SCOPE = 'https://www.googleapis.com/auth/datastore';
let cachedToken = null;

function base64Url(value) {
  return Buffer.from(value).toString('base64url');
}

function getServiceAccount() {
  const projectId = process.env.FIREBASE_PROJECT_ID;
  const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
  const privateKeyValue = process.env.FIREBASE_PRIVATE_KEY;
  const privateKey = privateKeyValue ? normalizePrivateKey(privateKeyValue) : undefined;
  if (!projectId || !clientEmail || !privateKey) {
    throw new Error('Firebase Admin credentials are required for Firestore access');
  }
  return { projectId, clientEmail, privateKey };
}

async function getAccessToken(account) {
  if (
    cachedToken &&
    cachedToken.projectId === account.projectId &&
    cachedToken.clientEmail === account.clientEmail &&
    cachedToken.expiresAt > Date.now() + 60_000
  ) {
    return cachedToken.value;
  }

  const now = Math.floor(Date.now() / 1000);
  const header = base64Url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claim = base64Url(
    JSON.stringify({
      iss: account.clientEmail,
      scope: FIRESTORE_SCOPE,
      aud: TOKEN_URL,
      iat: now,
      exp: now + 3600,
    })
  );
  const unsignedAssertion = `${header}.${claim}`;
  const signer = createSign('RSA-SHA256');
  signer.update(unsignedAssertion);
  signer.end();
  const assertion = `${unsignedAssertion}.${signer.sign(account.privateKey, 'base64url')}`;
  const response = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }),
  });
  if (!response.ok) {
    throw new Error(`Google OAuth token request failed (${response.status})`);
  }
  const token = await response.json();
  cachedToken = {
    projectId: account.projectId,
    clientEmail: account.clientEmail,
    value: token.access_token,
    expiresAt: Date.now() + token.expires_in * 1000,
  };
  return cachedToken.value;
}

function encodeValue(value) {
  if (value === null) return { nullValue: null };
  if (typeof value === 'string') return { stringValue: value };
  if (typeof value === 'boolean') return { booleanValue: value };
  if (typeof value === 'number') {
    return Number.isInteger(value)
      ? { integerValue: String(value) }
      : { doubleValue: value };
  }
  if (Array.isArray(value)) {
    return { arrayValue: { values: value.map(encodeValue) } };
  }
  if (typeof value === 'object') {
    return {
      mapValue: {
        fields: Object.fromEntries(
          Object.entries(value)
            .filter(([, child]) => child !== undefined)
            .map(([key, child]) => [key, encodeValue(child)])
        ),
      },
    };
  }
  throw new TypeError(`Unsupported Firestore value type: ${typeof value}`);
}

function decodeValue(value) {
  if ('nullValue' in value) return null;
  if ('stringValue' in value) return value.stringValue;
  if ('booleanValue' in value) return value.booleanValue;
  if ('integerValue' in value) return Number(value.integerValue);
  if ('doubleValue' in value) return value.doubleValue;
  if ('arrayValue' in value) return (value.arrayValue.values || []).map(decodeValue);
  if ('mapValue' in value) return decodeFields(value.mapValue.fields || {});
  throw new TypeError('Unsupported Firestore response value');
}

function decodeFields(fields) {
  return Object.fromEntries(Object.entries(fields).map(([key, value]) => [key, decodeValue(value)]));
}

function encodeDocument(document) {
  return {
    fields: Object.fromEntries(
      Object.entries(document)
        .filter(([, value]) => value !== undefined)
        .map(([key, value]) => [key, encodeValue(value)])
    ),
  };
}
function documentId(document) {
  return document.name.split('/').pop();
}

async function firestoreRequest(account, url, init = {}) {
  const token = await getAccessToken(account);
  const response = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
      ...init.headers,
    },
  });
  if (!response.ok) {
    const error = new Error(`Firestore REST request failed (${response.status})`);
    error.status = response.status;
    throw error;
  }
  const body = await response.text();
  return body ? JSON.parse(body) : null;
}

function isRetryableTxError(error) {
  if (!error) return false;
  if (error.name === 'AppError') return false;
  return error.status === 409 || error.status === 503;
}

export async function runFirestoreRestTransaction(fn, { maxAttempts = 5 } = {}) {
  const account = getServiceAccount();
  const documentsRoot =
    `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(account.projectId)}` +
    `/databases/(default)/documents`;
  const resourceName = (colName, id) =>
    `projects/${account.projectId}/databases/(default)/documents/${colName}/${id}`;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const begun = await firestoreRequest(account, `${documentsRoot}:beginTransaction`, {
      method: 'POST',
      body: JSON.stringify({ options: { readWrite: {} } }),
    });
    const txId = begun.transaction;
    const readCache = new Map();
    const staged = new Map();

    const rollbackBestEffort = async () => {
      try {
        await firestoreRequest(account, `${documentsRoot}:rollback`, {
          method: 'POST',
          body: JSON.stringify({ transaction: txId }),
        });
      } catch {
        // Best-effort rollback
      }
    };

    const tx = {
      async get(colName, id) {
        if (staged.size > 0) {
          throw new Error('Semua tx.get() harus dipanggil sebelum tx.create()/tx.update()');
        }
        const key = `${colName}/${id}`;
        if (readCache.has(key)) {
          const cached = readCache.get(key);
          return cached ? structuredClone(cached) : null;
        }
        const url =
          `${documentsRoot}/${encodeURIComponent(colName)}/${encodeURIComponent(id)}` +
          `?transaction=${encodeURIComponent(txId)}`;
        try {
          const doc = await firestoreRequest(account, url);
          const decoded = { id: documentId(doc), ...decodeFields(doc.fields || {}) };
          readCache.set(key, decoded);
          return structuredClone(decoded);
        } catch (error) {
          if (error.status === 404 || error.message.includes('(404)')) {
            readCache.set(key, null);
            return null;
          }
          throw error;
        }
      },
      create(colName, data) {
        const id = data.id || nanoid(12);
        const nowIso = new Date().toISOString();
        const doc = {
          ...data,
          id,
          createdAt: data.createdAt || nowIso,
          updatedAt: nowIso,
        };
        const key = `${colName}/${id}`;
        staged.set(key, { type: 'create', col: colName, id, doc: structuredClone(doc) });
        return structuredClone(doc);
      },
      update(colName, id, patch) {
        const key = `${colName}/${id}`;
        const stagedEntry = staged.get(key);
        const existing = stagedEntry ? stagedEntry.doc : readCache.get(key);
        if (!existing) {
          throw new Error(`Dokumen ${key} harus dibaca dengan tx.get() sebelum tx.update()`);
        }
        const prevType = stagedEntry?.type || 'update';
        const nowIso = new Date().toISOString();
        const updated = {
          ...existing,
          ...patch,
          id,
          updatedAt: nowIso,
        };
        staged.set(key, { type: prevType, col: colName, id, doc: structuredClone(updated) });
        return structuredClone(updated);
      },
    };

    let result;
    try {
      result = await fn(tx);
    } catch (error) {
      await rollbackBestEffort();
      if (isRetryableTxError(error) && attempt < maxAttempts) {
        await new Promise((resolve) => setTimeout(resolve, 25 * attempt));
        continue;
      }
      throw error;
    }

    if (staged.size === 0) {
      await rollbackBestEffort();
      return result;
    }

    try {
      await firestoreRequest(account, `${documentsRoot}:commit`, {
        method: 'POST',
        body: JSON.stringify({
          transaction: txId,
          writes: Array.from(staged.values()).map((w) => ({
            update: {
              name: resourceName(w.col, w.id),
              ...encodeDocument(w.doc),
            },
            currentDocument: { exists: w.type !== 'create' },
          })),
        }),
      });
      return result;
    } catch (error) {
      if (isRetryableTxError(error) && attempt < maxAttempts) {
        await new Promise((resolve) => setTimeout(resolve, 25 * attempt));
        continue;
      }
      throw error;
    }
  }
}

export function firestoreRestCollection(collectionName) {
  const account = getServiceAccount();
  const collectionUrl =
    `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(account.projectId)}` +
    `/databases/(default)/documents/${encodeURIComponent(collectionName)}`;

  function request(url, init = {}) {
    return firestoreRequest(account, url, init);
  }

  async function getAll() {
    const documents = [];
    let pageToken;
    do {
      const url = new URL(collectionUrl);
      url.searchParams.set('pageSize', '1000');
      if (pageToken) url.searchParams.set('pageToken', pageToken);
      const page = await request(url);
      documents.push(
        ...(page.documents || []).map((document) => ({
          id: documentId(document),
          ...decodeFields(document.fields || {}),
        }))
      );
      pageToken = page.nextPageToken;
    } while (pageToken);
    return documents;
  }

  async function getById(id) {
    const document = await request(`${collectionUrl}/${encodeURIComponent(id)}`);
    return {
      data: { id: documentId(document), ...decodeFields(document.fields || {}) },
      updateTime: document.updateTime,
    };
  }

  async function setDocument(id, document) {
    return request(`${collectionUrl}/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(encodeDocument(document)),
    });
  }

  return {
    getAll,
    async getById(id) {
      try {
        return (await getById(id)).data;
      } catch (error) {
        if (error.message.includes('(404)')) return null;
        throw error;
      }
    },
    async getByIdWithVersion(id) {
      try {
        return await getById(id);
      } catch (error) {
        if (error.message.includes('(404)')) return null;
        throw error;
      }
    },
    async find(predicate) {
      return (await getAll()).filter(predicate);
    },
    async findOne(predicate) {
      return (await getAll()).find(predicate) || null;
    },
    async create(data) {
      const id = data.id || nanoid(12);
      const document = {
        ...data,
        id,
        createdAt: data.createdAt || new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      await setDocument(id, document);
      return document;
    },
    async update(id, patch) {
      const snapshot = await getById(id).catch((error) => {
        if (error.message.includes('(404)')) return null;
        throw error;
      });
      const existing = snapshot?.data;
      if (!existing) return null;
      const updated = { ...existing, ...patch, id, updatedAt: new Date().toISOString() };
      await setDocument(id, updated);
      return updated;
    },
    async remove(id) {
      await request(`${collectionUrl}/${encodeURIComponent(id)}`, { method: 'DELETE' });
      return true;
    },
    async clear() {
      const documents = await getAll();
      await Promise.all(
        documents.map((document) =>
          request(`${collectionUrl}/${encodeURIComponent(document.id)}`, { method: 'DELETE' })
        )
      );
    },
  };
}

export async function commitFirestoreRestPosSale({ stockUpdates, order, cashflows }) {
  const account = getServiceAccount();
  const documentsUrl =
    `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(account.projectId)}` +
    '/databases/(default)/documents';
  const writes = [
    ...stockUpdates.map(({ id, stock, updatedAt, expectedUpdateTime }) => ({
      update: {
        name: `${documentsUrl}/products/${encodeURIComponent(id)}`,
        fields: encodeDocument({ stock, updatedAt }).fields,
      },
      updateMask: { fieldPaths: ['stock', 'updatedAt'] },
      currentDocument: { updateTime: expectedUpdateTime },
    })),
    ...[order, ...cashflows].map((document) => ({
      update: {
        name: `${documentsUrl}/${document.collection}/${encodeURIComponent(document.id)}`,
        fields: encodeDocument(document.data).fields,
      },
      currentDocument: { exists: false },
    })),
  ];

  const token = await getAccessToken(account);
  const response = await fetch(`${documentsUrl}:commit`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ writes }),
  });
  if (response.status === 409 || response.status === 400) {
    const body = await response.text();
    if (/FAILED_PRECONDITION|ABORTED|ALREADY_EXISTS|condition/i.test(body)) {
      const error = new Error('Data produk berubah. Muat ulang produk lalu coba transaksi lagi.');
      error.status = 409;
      throw error;
    }
  }
  if (!response.ok) {
    throw new Error(`Firestore REST POS commit failed (${response.status})`);
  }
}

function documentWrite(documentsUrl, collection, id, data, options = {}) {
  return {
    update: {
      name: `${documentsUrl}/${collection}/${encodeURIComponent(id)}`,
      fields: encodeDocument(data).fields,
    },
    ...(options.updateTime
      ? {
          updateMask: { fieldPaths: Object.keys(data) },
          currentDocument: { updateTime: options.updateTime },
        }
      : { currentDocument: { exists: false } }),
  };
}

async function commitMarketplaceWrites(writes, label) {
  const account = getServiceAccount();
  const documentsUrl =
    `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(account.projectId)}` +
    '/databases/(default)/documents';
  const token = await getAccessToken(account);
  const response = await fetch(`${documentsUrl}:commit`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ writes: writes(documentsUrl) }),
  });
  if (response.status === 409 || response.status === 400) {
    const body = await response.text();
    if (/FAILED_PRECONDITION|ABORTED|ALREADY_EXISTS|condition/i.test(body)) {
      const error = new Error('Data order atau stok berubah. Muat ulang lalu coba lagi.');
      error.status = 409;
      throw error;
    }
  }
  if (!response.ok) {
    throw new Error(`Firestore REST ${label} commit failed (${response.status})`);
  }
}

export function commitFirestoreRestMarketplaceReservation({ reservations, order }) {
  return commitMarketplaceWrites(
    (documentsUrl) => [
      ...reservations.map((item) =>
        documentWrite(
          documentsUrl,
          'products',
          item.id,
          {
            reservedStock: item.expectedReservedStock + item.quantity,
            updatedAt: item.updatedAt,
          },
          { updateTime: item.expectedUpdateTime }
        )
      ),
      documentWrite(documentsUrl, order.collection, order.data.id, order.data),
    ],
    'marketplace reservation'
  );
}

export function commitFirestoreRestMarketplacePayment({ order, stockUpdates, cashflows }) {
  return commitMarketplaceWrites(
    (documentsUrl) => [
      ...stockUpdates.map((item) =>
        documentWrite(
          documentsUrl,
          'products',
          item.id,
          {
            stock: item.expectedStock - item.quantity,
            reservedStock: item.expectedReservedStock - item.quantity,
            updatedAt: order.data.updatedAt,
          },
          { updateTime: item.expectedUpdateTime }
        )
      ),
      documentWrite(
        documentsUrl,
        'orders',
        order.id,
        order.data,
        { updateTime: order.expectedUpdateTime }
      ),
      ...cashflows.map((cashflow) =>
        documentWrite(documentsUrl, cashflow.collection, cashflow.data.id, cashflow.data)
      ),
    ],
    'marketplace payment'
  );
}

export function commitFirestoreRestMarketplaceRelease({ order, reservations }) {
  return commitMarketplaceWrites(
    (documentsUrl) => [
      ...reservations.map((item) =>
        documentWrite(
          documentsUrl,
          'products',
          item.id,
          {
            reservedStock: item.expectedReservedStock - item.quantity,
            updatedAt: order.data.updatedAt,
          },
          { updateTime: item.expectedUpdateTime }
        )
      ),
      documentWrite(
        documentsUrl,
        'orders',
        order.id,
        order.data,
        { updateTime: order.expectedUpdateTime }
      ),
    ],
    'marketplace release'
  );
}

export function commitFirestoreRestProductUpdate({ id, patch, expectedUpdateTime }) {
  return commitMarketplaceWrites(
    (documentsUrl) => [
      documentWrite(documentsUrl, 'products', id, patch, { updateTime: expectedUpdateTime }),
    ],
    'product update'
  );
}

export function commitFirestoreRestProductDelete({ id, expectedUpdateTime }) {
  return commitMarketplaceWrites(
    (documentsUrl) => [
      {
        delete: `${documentsUrl}/products/${encodeURIComponent(id)}`,
        currentDocument: { updateTime: expectedUpdateTime },
      },
    ],
    'product delete'
  );
}
