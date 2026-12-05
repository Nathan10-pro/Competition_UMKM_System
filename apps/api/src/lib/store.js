/**
 * Data adapter:
 * - Pakai Firestore jika env Firebase terisi
 * - Fallback otomatis ke in-memory jika belum
 */

import { nanoid } from 'nanoid';
import { initFirebase, getDb, isFirebaseReady } from './firebase.js';

// ─── In-memory store ───────────────────────────────────────────────
const memory = {
  users: new Map(),
  products: new Map(),
  orders: new Map(),
  cashflows: new Map(),
  collaborations: new Map(),
  merchants: new Map(),
};

function memCollection(name) {
  return {
    async getAll() {
      return Array.from(memory[name].values());
    },
    async getById(id) {
      return memory[name].get(id) || null;
    },
    async find(predicate) {
      return Array.from(memory[name].values()).filter(predicate);
    },
    async findOne(predicate) {
      return Array.from(memory[name].values()).find(predicate) || null;
    },
    async create(data) {
      const id = data.id || nanoid(12);
      const doc = { ...data, id, createdAt: data.createdAt || new Date().toISOString(), updatedAt: new Date().toISOString() };
      memory[name].set(id, doc);
      return doc;
    },
    async update(id, patch) {
      const existing = memory[name].get(id);
      if (!existing) return null;
      const updated = { ...existing, ...patch, id, updatedAt: new Date().toISOString() };
      memory[name].set(id, updated);
      return updated;
    },
    async remove(id) {
      return memory[name].delete(id);
    },
    async clear() {
      memory[name].clear();
    },
  };
}

// ─── Firestore collection helper ────────────────────────────────────
function firestoreCollection(name) {
  const db = getDb();
  return {
    async getAll() {
      const snap = await db.collection(name).get();
      return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    },
    async getById(id) {
      const doc = await db.collection(name).doc(id).get();
      return doc.exists ? { id: doc.id, ...doc.data() } : null;
    },
    async find(predicate) {
      // Firestore tidak support arbitrary predicate → ambil semua lalu filter
      const all = await this.getAll();
      return all.filter(predicate);
    },
    async findOne(predicate) {
      const all = await this.getAll();
      return all.find(predicate) || null;
    },
    async create(data) {
      const id = data.id || nanoid(12);
      const doc = { ...data, id, createdAt: data.createdAt || new Date().toISOString(), updatedAt: new Date().toISOString() };
      await db.collection(name).doc(id).set(doc);
      return doc;
    },
    async update(id, patch) {
      const ref = db.collection(name).doc(id);
      const existing = await ref.get();
      if (!existing.exists) return null;
      const updated = { ...existing.data(), ...patch, id, updatedAt: new Date().toISOString() };
      await ref.set(updated);
      return updated;
    },
    async remove(id) {
      await db.collection(name).doc(id).delete();
      return true;
    },
    async clear() {
      const snap = await db.collection(name).get();
      const batch = db.batch();
      snap.docs.forEach((d) => batch.delete(d.ref));
      await batch.commit();
    },
  };
}

// ─── Public API ─────────────────────────────────────────────────────
let mode = 'memory';

export function initStore() {
  const fb = initFirebase();
  if (fb) {
    mode = 'firestore';
    console.log('[store] mode: firestore');
  } else {
    mode = 'memory';
    console.log('[store] mode: in-memory (Firebase env belum diisi)');
  }
}

function col(name) {
  return mode === 'firestore' ? firestoreCollection(name) : memCollection(name);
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
};
