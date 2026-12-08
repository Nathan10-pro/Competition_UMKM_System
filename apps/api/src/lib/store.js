/**
 * Data adapter:
 * - Pakai Firestore jika env Firebase terisi
 * - Fallback otomatis ke in-memory jika belum (terisi data awal UMKM lokal)
 */

import bcrypt from 'bcryptjs';
import { nanoid } from 'nanoid';
import { initFirebase, getDb, isFirebaseReady } from './firebase.js';
import { firestoreRestCollection, runFirestoreRestTransaction } from './firestore-rest.js';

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
  const passwordHash = bcrypt.hashSync('password123', 10);

  const users = [
    { id: 'user_buyer_01', name: 'Budi Santoso', email: 'buyer@karyaloka.test', password: passwordHash, role: 'buyer' },
    { id: 'user_merchant_01', name: 'Siti Aminah', email: 'merchant@karyaloka.test', password: passwordHash, role: 'merchant' },
    { id: 'user_curator_01', name: 'Andi Wijaya', email: 'curator@karyaloka.test', password: passwordHash, role: 'curator' },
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
    memory.products.set(p.id, { ...p, createdAt: daysAgo(6), updatedAt: now });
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
    memory.orders.set(o.id, { ...o, updatedAt: now });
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
    { id: 'cf_exp_1', merchantId: 'user_merchant_01', type: 'expense', category: 'bahan baku', costType: 'cogs', amount: 180000, voided: false, description: 'Pengadaan singkong dan bumbu segar', createdAt: daysAgo(5, 1) },
    { id: 'cf_exp_2', merchantId: 'mrc_02', type: 'expense', category: 'bahan baku', costType: 'cogs', amount: 680000, voided: false, description: 'Benang katun & pasta pewarna indigo', createdAt: daysAgo(4, 2) },
    { id: 'cf_exp_3', merchantId: 'user_merchant_01', type: 'expense', category: 'kemasan', costType: 'cogs', amount: 95000, voided: false, description: 'Standing pouch & stiker merek', createdAt: daysAgo(2, 2) },
    { id: 'cf_exp_4', merchantId: 'user_merchant_01', type: 'expense', category: 'operasional', costType: 'operating', amount: 65000, voided: false, description: 'Minyak goreng & gas produksi', createdAt: daysAgo(0, 2) },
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
  runTransaction: (fn) => {
    if (mode === 'firestore-rest') return runFirestoreRestTransaction(fn);
    if (mode === 'firestore') return runFirestoreTransaction(fn);
    return runMemoryTransaction(fn);
  },
  getMode: () => mode,
  isFirebaseReady,
};
