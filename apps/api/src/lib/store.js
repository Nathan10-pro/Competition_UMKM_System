/**
 * Selects the configured persistence adapter and exposes the store API.
 */

import { nanoid } from 'nanoid';
import { initFirebase, getDb, isFirebaseReady } from './firebase.js';
import { firestoreRestCollection, runFirestoreRestTransaction } from './firestore-rest.js';
import { createFirestoreCollection, createMemoryCollection } from './store/collections.js';
import { seedMemoryDefaults } from './store/seed.js';
import { createStoreTransactions } from './store/transactions.js';

// ─── In-memory store ───────────────────────────────────────────────
const memory = {
  users: new Map(),
  products: new Map(),
  orders: new Map(),
  cashflows: new Map(),
  collaborations: new Map(),
  merchants: new Map(),
};

// Public store API
let mode = 'memory';
let memoryTxQueue = Promise.resolve();

function runMemoryTransaction(fn) {
  const execute = async () => {
    const readCache = new Map();
    const staged = new Map();

    const tx = {
      async get(colName, id) {
        const key = `${colName}/${id}`;
        if (readCache.has(key)) {
          const cached = readCache.get(key);
          return cached ? structuredClone(cached) : null;
        }
        const doc = memory[colName]?.get(id) || null;
        readCache.set(key, doc ? structuredClone(doc) : null);
        return doc ? structuredClone(doc) : null;
      },
      create(colName, data) {
        const id = data.id || nanoid(12);
        const key = `${colName}/${id}`;
        if (staged.has(key) || memory[colName]?.has(id)) {
          throw new Error(`Dokumen ${key} sudah ada`);
        }
        const nowIso = new Date().toISOString();
        const doc = {
          ...data,
          id,
          createdAt: data.createdAt || nowIso,
          updatedAt: nowIso,
        };
        staged.set(key, { type: 'create', col: colName, id, doc: structuredClone(doc) });
        return structuredClone(doc);
      },
      update(colName, id, patch) {
        const key = `${colName}/${id}`;
        const stagedEntry = staged.get(key);
        const existing = stagedEntry
          ? stagedEntry.doc
          : readCache.has(key)
            ? readCache.get(key)
            : memory[colName]?.get(id) || null;
        if (!existing) {
          throw new Error(`Dokumen ${key} tidak ditemukan`);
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

    const result = await fn(tx);
    for (const w of staged.values()) {
      memory[w.col].set(w.id, structuredClone(w.doc));
    }
    return result;
  };

  const next = memoryTxQueue.then(execute);
  memoryTxQueue = next.then(
    () => undefined,
    () => undefined
  );
  return next;
}

async function runFirestoreTransaction(fn) {
  const db = getDb();
  return db.runTransaction(async (fbTx) => {
    const readCache = new Map();
    const staged = new Map();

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
        const snap = await fbTx.get(db.collection(colName).doc(id));
        const decoded = snap.exists ? { id: snap.id, ...snap.data() } : null;
        readCache.set(key, decoded ? structuredClone(decoded) : null);
        return decoded ? structuredClone(decoded) : null;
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

    const result = await fn(tx);
    for (const w of staged.values()) {
      const ref = db.collection(w.col).doc(w.id);
      if (w.type === 'create') {
        fbTx.create(ref, w.doc);
      } else {
        fbTx.set(ref, w.doc);
      }
    }
    return result;
  });
}

export async function initStore() {
  const fb = await initFirebase();
  if (fb === 'rest') {
    mode = 'firestore-rest';
    console.log('[store] mode: firestore-rest');
  } else if (fb) {
    mode = 'firestore';
    console.log('[store] mode: firestore');
  } else {
    mode = 'memory';
    seedMemoryDefaults(memory);
    console.log('[store] mode: in-memory (Firebase env belum diisi)');
  }
}

function col(name) {
  if (mode === 'firestore-rest') return firestoreRestCollection(name);
  if (mode === 'firestore') return createFirestoreCollection(getDb(), name);
  return createMemoryCollection(memory, name);
}

export const store = {
  users: () => col('users'),
  products: () => col('products'),
  orders: () => col('orders'),
  cashflows: () => col('cashflows'),
  collaborations: () => col('collaborations'),
  merchants: () => col('merchants'),
  runTransaction: (fn) => {
    if (mode === 'firestore-rest') return runFirestoreRestTransaction(fn);
    if (mode === 'firestore') return runFirestoreTransaction(fn);
    return runMemoryTransaction(fn);
  },
  getMode: () => mode,
  isFirebaseReady,
  ...createStoreTransactions({ getMode: () => mode, memory, getDb, col }),
};
