/**
 * Data adapter:
 * - Pakai Firestore jika env Firebase terisi
 * - Fallback otomatis ke in-memory jika belum (terisi data awal UMKM lokal)
 */

import { nanoid } from 'nanoid';
import { initFirebase, getDb, isFirebaseReady } from './firebase.js';
import {
  commitFirestoreRestMarketplacePayment,
  commitFirestoreRestMarketplaceRelease,
  commitFirestoreRestMarketplaceReservation,
  commitFirestoreRestProductDelete,
  commitFirestoreRestProductUpdate,
  commitFirestoreRestPosSale,
  firestoreRestCollection,
} from './firestore-rest.js';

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

  const daysAgo = (n, hourOffset = 0) =>
    new Date(Date.now() - n * 24 * 60 * 60 * 1000 - hourOffset * 60 * 60 * 1000).toISOString();
  const now = daysAgo(0);
  const users = [
    { id: 'user_buyer_01', name: 'Budi Santoso', email: 'buyer@karyaloka.test', role: 'buyer' },
    { id: 'user_merchant_01', name: 'Siti Aminah', email: 'merchant@karyaloka.test', role: 'merchant' },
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
      imageUrl: '/assets/samples/kuliner.svg',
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
      imageUrl: '/assets/samples/kriya.svg',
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
      imageUrl: '/assets/samples/fesyen.svg',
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
      imageUrl: '/assets/samples/agro.svg',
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
      imageUrl: '/assets/samples/kuliner.svg',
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
      imageUrl: '/assets/samples/kriya.svg',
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
      imageUrl: '/assets/samples/fesyen.svg',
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
      imageUrl: '/assets/samples/agro.svg',
      description: 'Seduhan rimpang jahe merah dan serai kering tanpa gula rafinasi.',
    },
    {
      id: 'prd_09',
      merchantId: 'user_merchant_01',
      name: 'Keripik Singkong Balado Jeruk Purut',
      category: 'Kuliner',
      price: 24000,
      hpp: 13000,
      hppCost: 13000,
      stock: 30,
      minStockAlert: 8,
      unit: 'pack',
      imageUrl: '/assets/samples/kuliner.svg',
      description: 'Keripik singkong pedas manis beraroma daun jeruk purut, kemasan 200g.',
    },
  ];
  for (const p of products) {
    memory.products.set(p.id, { ...p, reservedStock: 0, createdAt: daysAgo(6), updatedAt: now });
  }

  const orders = [
    {
      id: 'ord_01',
      buyerId: 'user_buyer_01',
      merchantId: 'user_merchant_01',
      merchantIds: ['user_merchant_01'],
      items: [{ productId: 'prd_01', name: 'Keripik Singkong Rempah Nusantara', price: 22000, hpp: 12000, quantity: 12, subtotal: 264000, merchantId: 'user_merchant_01' }],
      total: 264000,
      status: 'completed',
      paymentMethod: 'cash',
      channel: 'pos',
      note: 'Kasir Mini',
      customerName: 'Walk-in',
      stockRestored: false,
      cashflowReversed: false,
      createdAt: daysAgo(6, 2),
    },
    {
      id: 'ord_02',
      buyerId: 'user_buyer_01',
      merchantId: 'mrc_04',
      merchantIds: ['mrc_04'],
      items: [{ productId: 'prd_02', name: 'Nampan Anyaman Bambu Tali Natural', price: 135000, hpp: 78000, quantity: 4, subtotal: 540000, merchantId: 'mrc_04' }],
      total: 540000,
      status: 'completed',
      paymentMethod: 'qris',
      channel: 'marketplace',
      note: '',
      customerName: 'Budi Santoso',
      stockRestored: false,
      cashflowReversed: false,
      createdAt: daysAgo(5, 3),
    },
    {
      id: 'ord_03',
      buyerId: 'user_buyer_01',
      merchantId: 'mrc_02',
      merchantIds: ['mrc_02'],
      items: [{ productId: 'prd_03', name: 'Syal Batik Tulis Pewarna Indigo', price: 185000, hpp: 110000, quantity: 5, subtotal: 925000, merchantId: 'mrc_02' }],
      total: 925000,
      status: 'completed',
      paymentMethod: 'qris',
      channel: 'marketplace',
      note: '',
      customerName: 'Budi Santoso',
      stockRestored: false,
      cashflowReversed: false,
      createdAt: daysAgo(4, 1),
    },
    {
      id: 'ord_04',
      buyerId: 'user_buyer_01',
      merchantId: 'user_merchant_01',
      merchantIds: ['user_merchant_01'],
      items: [{ productId: 'prd_09', name: 'Keripik Singkong Balado Jeruk Purut', price: 24000, hpp: 13000, quantity: 15, subtotal: 360000, merchantId: 'user_merchant_01' }],
      total: 360000,
      status: 'completed',
      paymentMethod: 'qris',
      channel: 'pos',
      note: 'Kasir Mini',
      customerName: 'Walk-in',
      stockRestored: false,
      cashflowReversed: false,
      createdAt: daysAgo(3, 2),
    },
    {
      id: 'ord_05',
      buyerId: 'user_buyer_01',
      merchantId: 'mrc_03',
      merchantIds: ['mrc_03'],
      items: [{ productId: 'prd_04', name: 'Madu Hutan Multiflora Panen Lestari 350ml', price: 98000, hpp: 56000, quantity: 6, subtotal: 588000, merchantId: 'mrc_03' }],
      total: 588000,
      status: 'completed',
      paymentMethod: 'cash',
      channel: 'marketplace',
      note: '',
      customerName: 'Budi Santoso',
      stockRestored: false,
      cashflowReversed: false,
      createdAt: daysAgo(2, 4),
    },
    {
      id: 'ord_06',
      buyerId: 'user_buyer_01',
      merchantId: 'mrc_05',
      merchantIds: ['mrc_05'],
      items: [{ productId: 'prd_05', name: 'Kopi Arabika Gayo Sangrai Medium 250g', price: 88000, hpp: 49000, quantity: 8, subtotal: 704000, merchantId: 'mrc_05' }],
      total: 704000,
      status: 'completed',
      paymentMethod: 'qris',
      channel: 'marketplace',
      note: '',
      customerName: 'Budi Santoso',
      stockRestored: false,
      cashflowReversed: false,
      createdAt: daysAgo(2, 1),
    },
    {
      id: 'ord_07',
      buyerId: 'user_buyer_01',
      merchantId: 'user_merchant_01',
      merchantIds: ['user_merchant_01'],
      items: [
        { productId: 'prd_01', name: 'Keripik Singkong Rempah Nusantara', price: 22000, hpp: 12000, quantity: 10, subtotal: 220000, merchantId: 'user_merchant_01' },
        { productId: 'prd_09', name: 'Keripik Singkong Balado Jeruk Purut', price: 24000, hpp: 13000, quantity: 5, subtotal: 120000, merchantId: 'user_merchant_01' },
      ],
      total: 340000,
      status: 'confirmed',
      paymentMethod: 'qris',
      channel: 'marketplace',
      note: 'Kemas rapi untuk oleh-oleh',
      customerName: 'Budi Santoso',
      stockRestored: false,
      cashflowReversed: false,
      createdAt: daysAgo(1, 2),
    },
    {
      id: 'ord_08',
      buyerId: 'user_buyer_01',
      merchantId: 'mrc_02',
      merchantIds: ['mrc_02'],
      items: [{ productId: 'prd_07', name: 'Kemeja Lurik Tenun Kombinasi Sogan', price: 275000, hpp: 162000, quantity: 3, subtotal: 825000, merchantId: 'mrc_02' }],
      total: 825000,
      status: 'completed',
      paymentMethod: 'qris',
      channel: 'marketplace',
      note: '',
      customerName: 'Budi Santoso',
      stockRestored: false,
      cashflowReversed: false,
      createdAt: daysAgo(1, 1),
    },
    {
      id: 'ord_09',
      buyerId: 'user_buyer_01',
      merchantId: 'user_merchant_01',
      merchantIds: ['user_merchant_01'],
      items: [{ productId: 'prd_01', name: 'Keripik Singkong Rempah Nusantara', price: 22000, hpp: 12000, quantity: 8, subtotal: 176000, merchantId: 'user_merchant_01' }],
      total: 176000,
      status: 'pending',
      paymentMethod: 'cash',
      channel: 'marketplace',
      note: 'Ambil sore',
      customerName: 'Budi Santoso',
      stockRestored: false,
      cashflowReversed: false,
      createdAt: daysAgo(0, 1),
    },
  ];
  for (const o of orders) {
    memory.orders.set(o.id, {
      ...o,
      source: o.source || 'online',
      paymentStatus: o.paymentStatus || 'paid',
      updatedAt: now,
    });
  }

  let cfSeq = 1;
  orders.forEach((o) => {
    for (const item of o.items) {
      const cfId = `cf_in_${cfSeq++}`;
      const payLabel = o.paymentMethod === 'qris' ? 'QRIS' : 'Tunai';
      memory.cashflows.set(cfId, {
        id: cfId,
        merchantId: item.merchantId,
        type: 'income',
        category: 'penjualan',
        amount: item.subtotal,
        hppTotal: Number(item.hpp || 0) * Number(item.quantity || 1),
        paymentMethod: o.paymentMethod || 'cash',
        channel: o.channel || 'marketplace',
        voided: false,
        description: `Penjualan (${payLabel}): ${item.name} x${item.quantity}`,
        orderId: o.id,
        productId: item.productId,
        createdAt: o.createdAt,
        updatedAt: now,
      });
    }
  });

  const expenses = [
    { id: 'cf_exp_1', merchantId: 'user_merchant_01', type: 'expense', category: 'bahan baku', amount: 180000, voided: false, description: 'Pengadaan singkong dan bumbu segar', createdAt: daysAgo(5, 1) },
    { id: 'cf_exp_2', merchantId: 'mrc_02', type: 'expense', category: 'bahan baku', amount: 680000, voided: false, description: 'Benang katun & pasta pewarna indigo', createdAt: daysAgo(4, 2) },
    { id: 'cf_exp_3', merchantId: 'user_merchant_01', type: 'expense', category: 'kemasan', amount: 95000, voided: false, description: 'Standing pouch & stiker merek', createdAt: daysAgo(2, 2) },
    { id: 'cf_exp_4', merchantId: 'user_merchant_01', type: 'expense', category: 'operasional', amount: 65000, voided: false, description: 'Minyak goreng & gas produksi', createdAt: daysAgo(0, 2) },
  ];
  for (const e of expenses) {
    memory.cashflows.set(e.id, { ...e, updatedAt: now });
  }

  const collaborations = [
    {
      id: 'col_01',
      title: 'Paket Oleh-oleh Jogja',
      description: 'Gabungan keripik singkong rempah + syal batik mini untuk paket souvenir wisata.',
      initiatorId: 'user_merchant_01',
      partnerIds: ['mrc_02'],
      status: 'active',
      type: 'bundle',
      targetNote: 'Target 50 paket/bulan untuk toko oleh-oleh Malioboro',
    },
    {
      id: 'col_02',
      title: 'Supply Kemasan Bambu',
      description: 'Anyaman Bambu Asri memasok keranjang hantaran ke produsen kuliner lokal.',
      initiatorId: 'mrc_04',
      partnerIds: ['user_merchant_01', 'mrc_03'],
      status: 'proposed',
      type: 'supply',
      targetNote: 'Diskon 12% untuk pemesanan minimal 100 unit',
    },
    {
      id: 'col_03',
      title: 'Kopi + Madu Gift Set',
      description: 'Gift set seduh pagi kopi Gayo arabika + madu hutan multiflora.',
      initiatorId: 'mrc_05',
      partnerIds: ['mrc_03'],
      status: 'active',
      type: 'bundle',
      targetNote: 'Rilis edisi hampers akhir tahun',
    },
    {
      id: 'col_04',
      title: 'Pameran Bersama Kriya Nusantara',
      description: 'Booth kolaborasi produk gerabah dan anyaman bambu di festival kerajinan.',
      initiatorId: 'mrc_04',
      partnerIds: ['mrc_06'],
      status: 'completed',
      type: 'event',
      targetNote: 'Berbagi biaya sewa stan 50:50',
    },
    {
      id: 'col_05',
      title: 'Pengadaan Kemasan Ramah Lingkungan',
      description: 'Pembelian bersama kertas kraft & label cetak agar biaya satuan lebih hemat.',
      initiatorId: 'user_merchant_01',
      partnerIds: ['mrc_05'],
      status: 'proposed',
      type: 'procurement',
      targetNote: 'Hemat ongkir dan cetak kolektif bulan ini',
    },
  ];
  for (const c of collaborations) {
    memory.collaborations.set(c.id, { ...c, createdAt: daysAgo(3), updatedAt: now });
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
          (product.reservedStock || 0) > product.stock - update.quantity ||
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
          (data.reservedStock || 0) > data.stock - update.quantity ||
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
  async reserveMarketplaceOrder({ reservations, order }) {
    if (mode === 'memory') {
      for (const reservation of reservations) {
        const product = memory.products.get(reservation.id);
        if (
          !product ||
          product.stock !== reservation.expectedStock ||
          (product.reservedStock || 0) !== reservation.expectedReservedStock ||
          product.updatedAt !== reservation.expectedUpdateTime
        ) {
          const error = new Error('Stok berubah. Muat ulang produk lalu coba lagi.');
          error.status = 409;
          throw error;
        }
      }
      for (const reservation of reservations) {
        const product = memory.products.get(reservation.id);
        memory.products.set(reservation.id, {
          ...product,
          reservedStock: (product.reservedStock || 0) + reservation.quantity,
          updatedAt: reservation.updatedAt,
        });
      }
      memory.orders.set(order.data.id, order.data);
      return order.data;
    }

    if (mode === 'firestore-rest') {
      await commitFirestoreRestMarketplaceReservation({ reservations, order });
      return order.data;
    }

    const db = getDb();
    await db.runTransaction(async (transaction) => {
      const refs = reservations.map((reservation) =>
        db.collection('products').doc(reservation.id)
      );
      const snapshots = await Promise.all(refs.map((ref) => transaction.get(ref)));
      snapshots.forEach((snapshot, index) => {
        const reservation = reservations[index];
        const product = snapshot.data();
        if (
          !snapshot.exists ||
          product.stock !== reservation.expectedStock ||
          (product.reservedStock || 0) !== reservation.expectedReservedStock ||
          snapshot.updateTime?.toDate().toISOString() !== reservation.expectedUpdateTime
        ) {
          const error = new Error('Stok berubah. Muat ulang produk lalu coba lagi.');
          error.status = 409;
          throw error;
        }
      });
      reservations.forEach((reservation, index) => {
        transaction.update(refs[index], {
          reservedStock: reservation.expectedReservedStock + reservation.quantity,
          updatedAt: reservation.updatedAt,
        });
      });
      transaction.create(db.collection('orders').doc(order.data.id), order.data);
    });
    return order.data;
  },
  async settleMarketplaceOrder({ order, stockUpdates, cashflows }) {
    if (mode === 'memory') {
      const currentOrder = memory.orders.get(order.id);
      if (
        !currentOrder ||
        currentOrder.paymentStatus !== 'pending' ||
        currentOrder.updatedAt !== order.expectedUpdateTime
      ) {
        const error = new Error('Status order berubah. Muat ulang lalu coba lagi.');
        error.status = 409;
        throw error;
      }
      for (const update of stockUpdates) {
        const product = memory.products.get(update.id);
        if (
          !product ||
          product.stock !== update.expectedStock ||
          (product.reservedStock || 0) !== update.expectedReservedStock ||
          product.updatedAt !== update.expectedUpdateTime
        ) {
          const error = new Error('Stok berubah. Muat ulang produk lalu coba lagi.');
          error.status = 409;
          throw error;
        }
      }
      for (const update of stockUpdates) {
        const product = memory.products.get(update.id);
        memory.products.set(update.id, {
          ...product,
          stock: product.stock - update.quantity,
          reservedStock: (product.reservedStock || 0) - update.quantity,
          updatedAt: order.data.updatedAt,
        });
      }
      memory.orders.set(order.id, {
        ...currentOrder,
        ...order.data,
        updatedAt: order.data.updatedAt,
      });
      for (const cashflow of cashflows) memory.cashflows.set(cashflow.data.id, cashflow.data);
      return memory.orders.get(order.id);
    }

    if (mode === 'firestore-rest') {
      await commitFirestoreRestMarketplacePayment({ order, stockUpdates, cashflows });
      return order.data;
    }

    const db = getDb();
    await db.runTransaction(async (transaction) => {
      const orderRef = db.collection('orders').doc(order.id);
      const productRefs = stockUpdates.map((update) =>
        db.collection('products').doc(update.id)
      );
      const orderSnapshot = await transaction.get(orderRef);
      const productSnapshots = await Promise.all(
        productRefs.map((ref) => transaction.get(ref))
      );
      if (
        !orderSnapshot.exists ||
        orderSnapshot.data().paymentStatus !== 'pending' ||
        orderSnapshot.updateTime?.toDate().toISOString() !== order.expectedUpdateTime
      ) {
        const error = new Error('Status order berubah. Muat ulang lalu coba lagi.');
        error.status = 409;
        throw error;
      }
      productSnapshots.forEach((snapshot, index) => {
        const update = stockUpdates[index];
        const product = snapshot.data();
        if (
          !snapshot.exists ||
          product.stock !== update.expectedStock ||
          (product.reservedStock || 0) !== update.expectedReservedStock ||
          snapshot.updateTime?.toDate().toISOString() !== update.expectedUpdateTime
        ) {
          const error = new Error('Stok berubah. Muat ulang produk lalu coba lagi.');
          error.status = 409;
          throw error;
        }
      });
      stockUpdates.forEach((update, index) => {
        transaction.update(productRefs[index], {
          stock: update.expectedStock - update.quantity,
          reservedStock: update.expectedReservedStock - update.quantity,
          updatedAt: order.data.updatedAt,
        });
      });
      transaction.update(orderRef, order.data);
      cashflows.forEach((cashflow) => {
        transaction.create(db.collection('cashflows').doc(cashflow.data.id), cashflow.data);
      });
    });
    return order.data;
  },
  async releaseMarketplaceReservation({ order, reservations }) {
    if (mode === 'memory') {
      const currentOrder = memory.orders.get(order.id);
      if (
        !currentOrder ||
        currentOrder.paymentStatus !== 'pending' ||
        currentOrder.updatedAt !== order.expectedUpdateTime
      ) {
        const error = new Error('Status order berubah. Muat ulang lalu coba lagi.');
        error.status = 409;
        throw error;
      }
      for (const reservation of reservations) {
        const product = memory.products.get(reservation.id);
        if (
          !product ||
          (product.reservedStock || 0) !== reservation.expectedReservedStock ||
          product.updatedAt !== reservation.expectedUpdateTime
        ) {
          const error = new Error('Data reservasi stok berubah. Muat ulang lalu coba lagi.');
          error.status = 409;
          throw error;
        }
      }
      for (const reservation of reservations) {
        const product = memory.products.get(reservation.id);
        memory.products.set(reservation.id, {
          ...product,
          reservedStock: (product.reservedStock || 0) - reservation.quantity,
          updatedAt: order.data.updatedAt,
        });
      }
      memory.orders.set(order.id, {
        ...currentOrder,
        ...order.data,
        updatedAt: order.data.updatedAt,
      });
      return order.data;
    }

    if (mode === 'firestore-rest') {
      await commitFirestoreRestMarketplaceRelease({ order, reservations });
      return order.data;
    }

    const db = getDb();
    await db.runTransaction(async (transaction) => {
      const orderRef = db.collection('orders').doc(order.id);
      const productRefs = reservations.map((reservation) =>
        db.collection('products').doc(reservation.id)
      );
      const orderSnapshot = await transaction.get(orderRef);
      const productSnapshots = await Promise.all(
        productRefs.map((ref) => transaction.get(ref))
      );
      if (
        !orderSnapshot.exists ||
        orderSnapshot.data().paymentStatus !== 'pending' ||
        orderSnapshot.updateTime?.toDate().toISOString() !== order.expectedUpdateTime
      ) {
        const error = new Error('Status order berubah. Muat ulang lalu coba lagi.');
        error.status = 409;
        throw error;
      }
      productSnapshots.forEach((snapshot, index) => {
        const reservation = reservations[index];
        if (
          !snapshot.exists ||
          (snapshot.data().reservedStock || 0) !== reservation.expectedReservedStock ||
          snapshot.updateTime?.toDate().toISOString() !== reservation.expectedUpdateTime
        ) {
          const error = new Error('Data reservasi stok berubah. Muat ulang lalu coba lagi.');
          error.status = 409;
          throw error;
        }
      });
      reservations.forEach((reservation, index) => {
        transaction.update(productRefs[index], {
          reservedStock: reservation.expectedReservedStock - reservation.quantity,
          updatedAt: order.data.updatedAt,
        });
      });
      transaction.update(orderRef, order.data);
    });
    return order.data;
  },
  async updateProductIfUnchanged({ id, patch, expectedUpdateTime, expectedReservedStock }) {
    const updatedAt = new Date().toISOString();
    const data = { ...patch, updatedAt };
    if (mode === 'memory') {
      const product = memory.products.get(id);
      if (
        !product ||
        product.updatedAt !== expectedUpdateTime ||
        (product.reservedStock || 0) !== expectedReservedStock ||
        (Number(data.stock ?? product.stock) < expectedReservedStock)
      ) {
        const error = new Error('Stok produk berubah. Muat ulang lalu coba lagi.');
        error.status = 409;
        throw error;
      }
      const updated = { ...product, ...data, id };
      memory.products.set(id, updated);
      return updated;
    }

    if (mode === 'firestore-rest') {
      const existing = await col('products').getById(id);
      if (!existing) {
        const error = new Error('Produk tidak ditemukan.');
        error.status = 404;
        throw error;
      }
      await commitFirestoreRestProductUpdate({ id, patch: data, expectedUpdateTime });
      return { ...existing, ...data, id };
    }

    const db = getDb();
    const ref = db.collection('products').doc(id);
    let existing;
    await db.runTransaction(async (transaction) => {
      const snapshot = await transaction.get(ref);
      const product = snapshot.data();
      existing = product;
      const reservedStock = Number(product?.reservedStock || 0);
      if (
        !snapshot.exists ||
        snapshot.updateTime?.toDate().toISOString() !== expectedUpdateTime ||
        reservedStock !== expectedReservedStock ||
        Number(data.stock ?? product.stock) < reservedStock
      ) {
        const error = new Error('Stok produk berubah. Muat ulang lalu coba lagi.');
        error.status = 409;
        throw error;
      }
      transaction.update(ref, data);
    });
    return { ...existing, ...data, id };
  },
  async deleteUnreservedProduct({ id, expectedUpdateTime, expectedReservedStock }) {
    if (mode === 'memory') {
      const product = memory.products.get(id);
      if (
        !product ||
        product.updatedAt !== expectedUpdateTime ||
        (product.reservedStock || 0) !== expectedReservedStock ||
        expectedReservedStock > 0
      ) {
        const error = new Error('Produk berubah atau memiliki pesanan yang menunggu pembayaran.');
        error.status = 409;
        throw error;
      }
      memory.products.delete(id);
      return true;
    }

    if (mode === 'firestore-rest') {
      await commitFirestoreRestProductDelete({ id, expectedUpdateTime });
      return true;
    }

    const db = getDb();
    const ref = db.collection('products').doc(id);
    await db.runTransaction(async (transaction) => {
      const snapshot = await transaction.get(ref);
      const reservedStock = Number(snapshot.data()?.reservedStock || 0);
      if (
        !snapshot.exists ||
        snapshot.updateTime?.toDate().toISOString() !== expectedUpdateTime ||
        reservedStock !== expectedReservedStock ||
        reservedStock > 0
      ) {
        const error = new Error('Produk berubah atau memiliki pesanan yang menunggu pembayaran.');
        error.status = 409;
        throw error;
      }
      transaction.delete(ref);
    });
    return true;
  },
};
