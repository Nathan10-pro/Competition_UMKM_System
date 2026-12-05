/**
 * Seed data ke store (in-memory atau Firestore tergantung env)
 * 6 UMKM, 15 produk, 12 transaksi, 5 kolaborasi, 3 akun uji
 */
import 'dotenv/config';
import bcrypt from 'bcryptjs';
import { initStore, store } from '../src/lib/store.js';

initStore();

const PASSWORD = 'password123';
const hash = await bcrypt.hash(PASSWORD, 10);

async function clearAll() {
  await store.users().clear();
  await store.merchants().clear();
  await store.products().clear();
  await store.orders().clear();
  await store.cashflows().clear();
  await store.collaborations().clear();
}

async function seed() {
  console.log('Clearing existing data...');
  await clearAll();

  // ─── 3 Akun Uji ──────────────────────────────────────────────────
  const buyer = await store.users().create({
    id: 'user_buyer_01',
    name: 'Budi Santoso',
    email: 'buyer@karyaloka.test',
    password: hash,
    role: 'buyer',
  });

  const merchantUser = await store.users().create({
    id: 'user_merchant_01',
    name: 'Siti Aminah',
    email: 'merchant@karyaloka.test',
    password: hash,
    role: 'merchant',
  });

  const curator = await store.users().create({
    id: 'user_curator_01',
    name: 'Andi Wijaya',
    email: 'curator@karyaloka.test',
    password: hash,
    role: 'curator',
  });

  // ─── 6 UMKM ──────────────────────────────────────────────────────
  const merchantsData = [
    {
      id: 'user_merchant_01',
      userId: 'user_merchant_01',
      businessName: 'Keripik Singkong Bu Siti',
      city: 'Yogyakarta',
      category: 'Makanan',
      description: 'Keripik singkong renyah khas Jogja, tanpa pengawet.',
      verified: true,
    },
    {
      id: 'mrc_02',
      userId: 'mrc_02',
      businessName: 'Batik Tulis Lestari',
      city: 'Solo',
      category: 'Fashion',
      description: 'Batik tulis handmade motif klasik & kontemporer.',
      verified: true,
    },
    {
      id: 'mrc_03',
      userId: 'mrc_03',
      businessName: 'Madu Hutan Nusantara',
      city: 'Lampung',
      category: 'Makanan',
      description: 'Madu hutan murni dari peternak lokal.',
      verified: true,
    },
    {
      id: 'mrc_04',
      userId: 'mrc_04',
      businessName: 'Kerajinan Bambu Asri',
      city: 'Bandung',
      category: 'Kerajinan',
      description: 'Produk anyaman bambu ramah lingkungan.',
      verified: false,
    },
    {
      id: 'mrc_05',
      userId: 'mrc_05',
      businessName: 'Kopi Arabika Gayo',
      city: 'Aceh',
      category: 'Minuman',
      description: 'Single origin Gayo, roasted to order.',
      verified: true,
    },
    {
      id: 'mrc_06',
      userId: 'mrc_06',
      businessName: 'Sabun Herbal Alami',
      city: 'Bogor',
      category: 'Kecantikan',
      description: 'Sabun herbal tanpa bahan kimia berbahaya.',
      verified: false,
    },
  ];

  for (const m of merchantsData) {
    await store.merchants().create(m);
  }

  // Buat user dummy untuk merchant lain (kecuali yang sudah ada)
  for (const m of merchantsData.slice(1)) {
    await store.users().create({
      id: m.userId,
      name: m.businessName,
      email: `${m.id}@karyaloka.test`,
      password: hash,
      role: 'merchant',
    });
  }

  // ─── 15 Produk ───────────────────────────────────────────────────
  const productsData = [
    // Bu Siti
    { id: 'prd_01', merchantId: 'user_merchant_01', name: 'Keripik Singkong Original', price: 15000, stock: 80, category: 'Makanan', unit: 'pack', hpp: 8000, description: 'Rasa original, renyah, 200g' },
    { id: 'prd_02', merchantId: 'user_merchant_01', name: 'Keripik Singkong Balado', price: 17000, stock: 60, category: 'Makanan', unit: 'pack', hpp: 9000, description: 'Pedas manis balado, 200g' },
    { id: 'prd_03', merchantId: 'user_merchant_01', name: 'Keripik Singkong Keju', price: 18000, stock: 45, category: 'Makanan', unit: 'pack', hpp: 9500, description: 'Rasa keju creamy, 200g' },
    // Batik
    { id: 'prd_04', merchantId: 'mrc_02', name: 'Kain Batik Tulis Kawung', price: 350000, stock: 12, category: 'Fashion', unit: 'lembar', hpp: 220000, description: 'Motif kawung klasik, katun prima' },
    { id: 'prd_05', merchantId: 'mrc_02', name: 'Scarf Batik Mini', price: 85000, stock: 30, category: 'Fashion', unit: 'pcs', hpp: 45000, description: 'Scarf batik 50x50 cm' },
    { id: 'prd_06', merchantId: 'mrc_02', name: 'Kemeja Batik Pria', price: 275000, stock: 18, category: 'Fashion', unit: 'pcs', hpp: 160000, description: 'Lengan panjang, size M-L' },
    // Madu
    { id: 'prd_07', merchantId: 'mrc_03', name: 'Madu Hutan 250ml', price: 65000, stock: 40, category: 'Makanan', unit: 'botol', hpp: 35000, description: 'Madu murni 250ml' },
    { id: 'prd_08', merchantId: 'mrc_03', name: 'Madu Hutan 500ml', price: 115000, stock: 25, category: 'Makanan', unit: 'botol', hpp: 65000, description: 'Madu murni 500ml' },
    // Bambu
    { id: 'prd_09', merchantId: 'mrc_04', name: 'Tas Anyaman Bambu', price: 95000, stock: 20, category: 'Kerajinan', unit: 'pcs', hpp: 50000, description: 'Tas belanja anyaman bambu' },
    { id: 'prd_10', merchantId: 'mrc_04', name: 'Tempat Tisu Bambu', price: 45000, stock: 35, category: 'Kerajinan', unit: 'pcs', hpp: 22000, description: 'Kotak tisu dekoratif' },
    // Kopi
    { id: 'prd_11', merchantId: 'mrc_05', name: 'Kopi Gayo 200g', price: 78000, stock: 50, category: 'Minuman', unit: 'pack', hpp: 42000, description: 'Whole bean / ground' },
    { id: 'prd_12', merchantId: 'mrc_05', name: 'Kopi Gayo 500g', price: 175000, stock: 22, category: 'Minuman', unit: 'pack', hpp: 95000, description: 'Whole bean premium' },
    { id: 'prd_13', merchantId: 'mrc_05', name: 'Cold Brew Kit', price: 125000, stock: 15, category: 'Minuman', unit: 'set', hpp: 70000, description: 'Botol + filter + biji 100g' },
    // Sabun
    { id: 'prd_14', merchantId: 'mrc_06', name: 'Sabun Lavender', price: 28000, stock: 70, category: 'Kecantikan', unit: 'pcs', hpp: 12000, description: 'Sabun herbal lavender 100g' },
    { id: 'prd_15', merchantId: 'mrc_06', name: 'Sabun Kopi Scrub', price: 32000, stock: 55, category: 'Kecantikan', unit: 'pcs', hpp: 14000, description: 'Scrub kopi natural 100g' },
  ];

  for (const p of productsData) {
    await store.products().create(p);
  }

  // ─── 12 Transaksi (Orders) ───────────────────────────────────────
  const ordersData = [
    {
      id: 'ord_01',
      buyerId: 'user_buyer_01',
      merchantId: 'user_merchant_01',
      merchantIds: ['user_merchant_01'],
      items: [{ productId: 'prd_01', name: 'Keripik Singkong Original', price: 15000, quantity: 3, subtotal: 45000, merchantId: 'user_merchant_01' }],
      total: 45000,
      status: 'completed',
      note: '',
    },
    {
      id: 'ord_02',
      buyerId: 'user_buyer_01',
      merchantId: 'mrc_05',
      merchantIds: ['mrc_05'],
      items: [{ productId: 'prd_11', name: 'Kopi Gayo 200g', price: 78000, quantity: 2, subtotal: 156000, merchantId: 'mrc_05' }],
      total: 156000,
      status: 'completed',
      note: 'Giling medium',
    },
    {
      id: 'ord_03',
      buyerId: 'user_buyer_01',
      merchantId: 'mrc_02',
      merchantIds: ['mrc_02'],
      items: [{ productId: 'prd_05', name: 'Scarf Batik Mini', price: 85000, quantity: 1, subtotal: 85000, merchantId: 'mrc_02' }],
      total: 85000,
      status: 'shipped',
      note: '',
    },
    {
      id: 'ord_04',
      buyerId: 'user_buyer_01',
      merchantId: 'mrc_03',
      merchantIds: ['mrc_03'],
      items: [{ productId: 'prd_07', name: 'Madu Hutan 250ml', price: 65000, quantity: 2, subtotal: 130000, merchantId: 'mrc_03' }],
      total: 130000,
      status: 'confirmed',
      note: '',
    },
    {
      id: 'ord_05',
      buyerId: 'user_buyer_01',
      merchantId: 'user_merchant_01',
      merchantIds: ['user_merchant_01'],
      items: [
        { productId: 'prd_02', name: 'Keripik Singkong Balado', price: 17000, quantity: 5, subtotal: 85000, merchantId: 'user_merchant_01' },
        { productId: 'prd_03', name: 'Keripik Singkong Keju', price: 18000, quantity: 2, subtotal: 36000, merchantId: 'user_merchant_01' },
      ],
      total: 121000,
      status: 'pending',
      note: 'Untuk acara keluarga',
    },
  ];

  // Generate 7 more simple completed orders for variety
  const extraProducts = ['prd_09', 'prd_10', 'prd_14', 'prd_15', 'prd_04', 'prd_12', 'prd_08'];
  for (let i = 0; i < 7; i++) {
    const pid = extraProducts[i];
    const prod = productsData.find((p) => p.id === pid);
    ordersData.push({
      id: `ord_${String(i + 6).padStart(2, '0')}`,
      buyerId: 'user_buyer_01',
      merchantId: prod.merchantId,
      merchantIds: [prod.merchantId],
      items: [
        {
          productId: prod.id,
          name: prod.name,
          price: prod.price,
          quantity: 1 + (i % 3),
          subtotal: prod.price * (1 + (i % 3)),
          merchantId: prod.merchantId,
        },
      ],
      total: prod.price * (1 + (i % 3)),
      status: i % 2 === 0 ? 'completed' : 'processing',
      note: '',
    });
  }

  for (const o of ordersData) {
    await store.orders().create({
      ...o,
      createdAt: new Date(Date.now() - Math.random() * 14 * 24 * 60 * 60 * 1000).toISOString(),
    });
  }

  // ─── Cashflow dari order + manual ────────────────────────────────
  for (const o of ordersData) {
    for (const item of o.items) {
      await store.cashflows().create({
        merchantId: item.merchantId,
        type: 'income',
        category: 'penjualan',
        amount: item.subtotal,
        description: `Penjualan: ${item.name} x${item.quantity}`,
        orderId: o.id,
        productId: item.productId,
      });
    }
  }

  // Beberapa expense manual
  await store.cashflows().create({
    merchantId: 'user_merchant_01',
    type: 'expense',
    category: 'bahan baku',
    amount: 250000,
    description: 'Beli singkong 50kg',
  });
  await store.cashflows().create({
    merchantId: 'user_merchant_01',
    type: 'expense',
    category: 'kemasan',
    amount: 75000,
    description: 'Plastik standing pouch',
  });
  await store.cashflows().create({
    merchantId: 'mrc_05',
    type: 'expense',
    category: 'bahan baku',
    amount: 400000,
    description: 'Beli green bean Gayo 10kg',
  });

  // ─── 5 Kolaborasi (stub) ─────────────────────────────────────────
  const collabs = [
    {
      id: 'col_01',
      title: 'Paket Oleh-oleh Jogja',
      description: 'Gabungan keripik + batik mini untuk paket souvenir',
      initiatorId: 'user_merchant_01',
      partnerIds: ['mrc_02'],
      status: 'active',
      type: 'bundle',
    },
    {
      id: 'col_02',
      title: 'Supply Kemasan Bambu',
      description: 'Kerajinan Bambu memasok kemasan ke produsen makanan',
      initiatorId: 'mrc_04',
      partnerIds: ['user_merchant_01', 'mrc_03'],
      status: 'proposed',
      type: 'supply',
    },
    {
      id: 'col_03',
      title: 'Kopi + Madu Gift Set',
      description: 'Gift set kopi Gayo + madu hutan',
      initiatorId: 'mrc_05',
      partnerIds: ['mrc_03'],
      status: 'active',
      type: 'bundle',
    },
    {
      id: 'col_04',
      title: 'Pameran Bersama Bandung',
      description: 'Booth bersama di event UMKM Bandung',
      initiatorId: 'mrc_04',
      partnerIds: ['mrc_06'],
      status: 'completed',
      type: 'event',
    },
    {
      id: 'col_05',
      title: 'Bahan Baku Bersama',
      description: 'Pembelian bahan baku bersama untuk efisiensi',
      initiatorId: 'user_merchant_01',
      partnerIds: ['mrc_06'],
      status: 'proposed',
      type: 'procurement',
    },
  ];

  for (const c of collabs) {
    await store.collaborations().create(c);
  }

  console.log('✅ Seed selesai!');
  console.log('────────────────────────────');
  console.log('Akun uji:');
  console.log('  buyer@karyaloka.test    / password123  (buyer)');
  console.log('  merchant@karyaloka.test / password123  (merchant)');
  console.log('  curator@karyaloka.test  / password123  (curator)');
  console.log('────────────────────────────');
  console.log(`Store mode: ${store.getMode()}`);
  console.log(`Users: ${(await store.users().getAll()).length}`);
  console.log(`Merchants: ${(await store.merchants().getAll()).length}`);
  console.log(`Products: ${(await store.products().getAll()).length}`);
  console.log(`Orders: ${(await store.orders().getAll()).length}`);
  console.log(`Cashflows: ${(await store.cashflows().getAll()).length}`);
  console.log(`Collaborations: ${(await store.collaborations().getAll()).length}`);
}

seed().catch((err) => {
  console.error('Seed gagal:', err);
  process.exit(1);
});
