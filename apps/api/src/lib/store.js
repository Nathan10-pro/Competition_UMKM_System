/**
 * Selects the configured persistence adapter and exposes the store API.
 */

import { initFirebase, getDb, isFirebaseReady } from './firebase.js';
import { firestoreRestCollection } from './firestore-rest.js';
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
  getMode: () => mode,
  isFirebaseReady,
  ...createStoreTransactions({ getMode: () => mode, memory, getDb, col }),
};
