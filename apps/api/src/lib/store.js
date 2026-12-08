/**
 * Data adapter:
 * - Pakai Firestore jika env Firebase terisi
 * - Fallback otomatis ke in-memory jika belum (terisi data awal UMKM lokal)
 */

import { nanoid } from 'nanoid';
import { initFirebase, getDb, isFirebaseReady } from './firebase.js';
import { commitFirestoreRestPosSale, firestoreRestCollection } from './firestore-rest.js';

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
    async getByIdWithVersion(id) {
      const data = memory[name].get(id);
      return data ? { data, updateTime: data.updatedAt } : null;
    },
    async find(predicate) {
      return Array.from(memory[name].values()).filter(predicate);
    },
    async findOne(predicate) {
      return Array.from(memory[name].values()).find(predicate) || null;
    },
    async create(data) {
      const id = data.id || nanoid(12);
      const doc = {
        ...data,
        id,
        createdAt: data.createdAt || new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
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
    async getByIdWithVersion(id) {
      const doc = await db.collection(name).doc(id).get();
      return doc.exists
        ? { data: { id: doc.id, ...doc.data() }, updateTime: doc.updateTime.toDate().toISOString() }
        : null;
    },
    async find(predicate) {
      const all = await this.getAll();
      return all.filter(predicate);
    },
    async findOne(predicate) {
      const all = await this.getAll();
      return all.find(predicate) || null;
    },
    async create(data) {
      const id = data.id || nanoid(12);
      const doc = {
        ...data,
        id,
        createdAt: data.createdAt || new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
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

// ─── Seed Awal In-Memory (Lintas 4 Kategori: Kuliner, Kriya, Fesyen, Agro) ──
function seedMemoryDefaults() {
  if (memory.products.size > 0) return;

  const now = new Date().toISOString();
  const users = [
    { id: 'user_buyer_01', name: 'Budi Santoso', email: 'buyer@karyaloka.test', role: 'buyer' },
    { id: 'user_merchant_01', name: 'Siti Aminah', email: 'merchant@karyaloka.test', role: 'merchant' },
    { id: 'user_curator_01', name: 'Andi Wijaya', email: 'curator@karyaloka.test', role: 'curator' },
  ];
  for (const u of users) {
    memory.users.set(u.id, { ...u, createdAt: now, updatedAt: now });
  }

  const merchants = [
    { id: 'user_merchant_01', userId: 'user_merchant_01', businessName: 'Dapur Singkong Bu Siti', city: 'Yogyakarta', category: 'Kuliner', description: 'Olahan singkong renyah tanpa pengawet.', verified: true },
    { id: 'mrc_02', userId: 'mrc_02', businessName: 'Batik Tulis Lestari', city: 'Solo', category: 'Fesyen', description: 'Batik tulis pewarna alam motif klasik.', verified: true },
    { id: 'mrc_03', userId: 'mrc_03', businessName: 'Madu Hutan Nusantara', city: 'Lampung', category: 'Agro', description: 'Madu hutan murni panen lestari.', verified: true },
    { id: 'mrc_04', userId: 'mrc_04', businessName: 'Anyaman Bambu Asri', city: 'Tasikmalaya', category: 'Kriya', description: 'Anyaman bambu kontemporer ramah lingkungan.', verified: true },
    { id: 'mrc_05', userId: 'mrc_05', businessName: 'Kopi Lereng Gayo', city: 'Aceh Tengah', category: 'Kuliner', description: 'Single origin arabika sangrai lokal.', verified: true },
    { id: 'mrc_06', userId: 'mrc_06', businessName: 'Gerabah Kasongan Jaya', city: 'Bantul', category: 'Kriya', description: 'Keramik terakota untuk sajian dan dekorasi.', verified: false },
  ];
  for (const m of merchants) {
    memory.merchants.set(m.id, { ...m, createdAt: now, updatedAt: now });
  }

  const products = [
    {
      id: 'prd_01',
      merchantId: 'user_merchant_01',
      name: 'Keripik Singkong Rempah Nusantara',
      category: 'Kuliner',
      price: 22000,
      hpp: 12000,
      hppCost: 12000,
      stock: 42,
      minStockAlert: 10,
      unit: 'pack',
      imageUrl: '',
      description: 'Keripik singkong renyah bumbu daun jeruk dan ketumbar, kemasan 200g.',
    },
    {
      id: 'prd_02',
      merchantId: 'mrc_04',
      name: 'Nampan Anyaman Bambu Tali Natural',
      category: 'Kriya',
      price: 135000,
      hpp: 78000,
      hppCost: 78000,
      stock: 18,
      minStockAlert: 5,
      unit: 'pcs',
      imageUrl: '',
      description: 'Nampan saji anyaman rapat berbingkai rotan tahan lembap.',
    },
    {
      id: 'prd_03',
      merchantId: 'mrc_02',
      name: 'Syal Batik Tulis Pewarna Indigo',
      category: 'Fesyen',
      price: 185000,
      hpp: 110000,
      hppCost: 110000,
      stock: 6,
      minStockAlert: 8,
      unit: 'pcs',
      imageUrl: '',
      description: 'Syal katun organik celup indigo alami motif kawung modern.',
    },
    {
      id: 'prd_04',
      merchantId: 'mrc_03',
      name: 'Madu Hutan Multiflora Panen Lestari 350ml',
      category: 'Agro',
      price: 98000,
      hpp: 56000,
      hppCost: 56000,
      stock: 28,
      minStockAlert: 6,
      unit: 'botol',
      imageUrl: '',
      description: 'Madu mentah murni dari kelompok tani hutan Lampung.',
    },
    {
      id: 'prd_05',
      merchantId: 'mrc_05',
      name: 'Kopi Arabika Gayo Sangrai Medium 250g',
      category: 'Kuliner',
      price: 88000,
      hpp: 49000,
      hppCost: 49000,
      stock: 34,
      minStockAlert: 10,
      unit: 'pack',
      imageUrl: '',
      description: 'Biji kopi arabika dataran tinggi dengan catatan rasa cokelat dan karamel.',
    },
    {
      id: 'prd_06',
      merchantId: 'mrc_06',
      name: 'Set Cangkir Terakota Kasongan Glasir Matte',
      category: 'Kriya',
      price: 145000,
      hpp: 84000,
      hppCost: 84000,
      stock: 4,
      minStockAlert: 5,
      unit: 'set',
      imageUrl: '',
      description: 'Sepasang cangkir tanah liat pembakaran tinggi aman untuk minuman panas.',
    },
    {
      id: 'prd_07',
      merchantId: 'mrc_02',
      name: 'Kemeja Lurik Tenun Kombinasi Sogan',
      category: 'Fesyen',
      price: 275000,
      hpp: 162000,
      hppCost: 162000,
      stock: 15,
      minStockAlert: 5,
      unit: 'pcs',
      imageUrl: '',
      description: 'Busana kerja kasual dari tenun lurik ATBM berdaya serap tinggi.',
    },
    {
      id: 'prd_08',
      merchantId: 'mrc_03',
      name: 'Teh Jahe Merah & Serai Organik 150g',
      category: 'Agro',
      price: 54000,
      hpp: 29000,
      hppCost: 29000,
      stock: 0,
      minStockAlert: 5,
      unit: 'toples',
      imageUrl: '',
      description: 'Seduhan rimpang jahe merah dan serai kering tanpa gula rafinasi.',
    },
  ];
  for (const p of products) {
    memory.products.set(p.id, { ...p, createdAt: now, updatedAt: now });
  }

  const orders = [
    { id: 'ord_01', buyerId: 'user_buyer_01', merchantId: 'user_merchant_01', merchantIds: ['user_merchant_01'], items: [{ productId: 'prd_01', name: 'Keripik Singkong Rempah Nusantara', price: 22000, quantity: 12, subtotal: 264000, merchantId: 'user_merchant_01' }], total: 264000, status: 'completed', createdAt: '2026-11-20T09:00:00.000Z' },
    { id: 'ord_02', buyerId: 'user_buyer_01', merchantId: 'mrc_04', merchantIds: ['mrc_04'], items: [{ productId: 'prd_02', name: 'Nampan Anyaman Bambu Tali Natural', price: 135000, quantity: 4, subtotal: 540000, merchantId: 'mrc_04' }], total: 540000, status: 'completed', createdAt: '2026-11-22T11:30:00.000Z' },
    { id: 'ord_03', buyerId: 'user_buyer_01', merchantId: 'mrc_02', merchantIds: ['mrc_02'], items: [{ productId: 'prd_03', name: 'Syal Batik Tulis Pewarna Indigo', price: 185000, quantity: 5, subtotal: 925000, merchantId: 'mrc_02' }], total: 925000, status: 'completed', createdAt: '2026-11-25T14:15:00.000Z' },
    { id: 'ord_04', buyerId: 'user_buyer_01', merchantId: 'mrc_03', merchantIds: ['mrc_03'], items: [{ productId: 'prd_04', name: 'Madu Hutan Multiflora Panen Lestari 350ml', price: 98000, quantity: 6, subtotal: 588000, merchantId: 'mrc_03' }], total: 588000, status: 'completed', createdAt: '2026-11-28T10:10:00.000Z' },
    { id: 'ord_05', buyerId: 'user_buyer_01', merchantId: 'mrc_05', merchantIds: ['mrc_05'], items: [{ productId: 'prd_05', name: 'Kopi Arabika Gayo Sangrai Medium 250g', price: 88000, quantity: 8, subtotal: 704000, merchantId: 'mrc_05' }], total: 704000, status: 'completed', createdAt: '2026-12-01T15:20:00.000Z' },
    { id: 'ord_06', buyerId: 'user_buyer_01', merchantId: 'mrc_02', merchantIds: ['mrc_02'], items: [{ productId: 'prd_07', name: 'Kemeja Lurik Tenun Kombinasi Sogan', price: 275000, quantity: 3, subtotal: 825000, merchantId: 'mrc_02' }], total: 825000, status: 'completed', createdAt: '2026-12-03T13:45:00.000Z' },
  ];
  for (const o of orders) {
    memory.orders.set(o.id, { ...o, updatedAt: now });
  }

  orders.forEach((o, idx) => {
    const cfId = `cf_in_${idx + 1}`;
    memory.cashflows.set(cfId, {
      id: cfId,
      merchantId: o.merchantId,
      type: 'income',
      category: 'penjualan',
      amount: o.total,
      description: `Penjualan ${o.items[0].name}`,
      orderId: o.id,
      createdAt: o.createdAt,
      updatedAt: now,
    });
  });

  const expenses = [
    { id: 'cf_exp_1', merchantId: 'user_merchant_01', type: 'expense', category: 'bahan baku', amount: 420000, description: 'Pengadaan singkong dan bumbu segar', createdAt: '2026-11-21T08:00:00.000Z' },
    { id: 'cf_exp_2', merchantId: 'mrc_02', type: 'expense', category: 'bahan baku', amount: 680000, description: 'Benang katun & pasta pewarna indigo', createdAt: '2026-11-26T09:00:00.000Z' },
  ];
  for (const e of expenses) {
    memory.cashflows.set(e.id, { ...e, updatedAt: now });
  }
}

// ─── Public API ─────────────────────────────────────────────────────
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
    seedMemoryDefaults();
    console.log('[store] mode: in-memory (Firebase env belum diisi)');
  }
}

function col(name) {
  if (mode === 'firestore-rest') return firestoreRestCollection(name);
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
  async completePosSale({ stockUpdates, order, cashflows }) {
    if (mode === 'memory') {
      for (const update of stockUpdates) {
        const product = memory.products.get(update.id);
        if (
          !product ||
          product.merchantId !== order.data.merchantId ||
          product.stock !== update.expectedStock ||
          product.updatedAt !== update.expectedUpdateTime
        ) {
          const error = new Error('Stok berubah. Muat ulang produk lalu coba transaksi lagi.');
          error.status = 409;
          throw error;
        }
      }

      for (const update of stockUpdates) {
        const product = memory.products.get(update.id);
        memory.products.set(update.id, {
          ...product,
          stock: update.stock,
          updatedAt: update.updatedAt,
        });
      }
      memory.orders.set(order.data.id, order.data);
      for (const cashflow of cashflows) {
        memory.cashflows.set(cashflow.data.id, cashflow.data);
      }
      return order.data;
    }

    if (mode === 'firestore-rest') {
      await commitFirestoreRestPosSale({ stockUpdates, order, cashflows });
      return order.data;
    }

    const db = getDb();
    await db.runTransaction(async (transaction) => {
      const refs = stockUpdates.map((update) => db.collection('products').doc(update.id));
      const snapshots = await Promise.all(refs.map((ref) => transaction.get(ref)));
      snapshots.forEach((snapshot, index) => {
        const update = stockUpdates[index];
        const data = snapshot.data();
        const updateTime = snapshot.updateTime?.toDate().toISOString();
        if (
          !snapshot.exists ||
          data.merchantId !== order.data.merchantId ||
          data.stock !== update.expectedStock ||
          updateTime !== update.expectedUpdateTime
        ) {
          const error = new Error('Stok berubah. Muat ulang produk lalu coba transaksi lagi.');
          error.status = 409;
          throw error;
        }
      });

      stockUpdates.forEach((update, index) => {
        transaction.update(refs[index], { stock: update.stock, updatedAt: update.updatedAt });
      });
      transaction.create(db.collection('orders').doc(order.data.id), order.data);
      cashflows.forEach((cashflow) => {
        transaction.create(db.collection('cashflows').doc(cashflow.data.id), cashflow.data);
      });
    });
    return order.data;
  },
};
