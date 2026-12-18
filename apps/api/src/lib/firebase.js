import { cert, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { normalizePrivateKey } from './private-key.js';

let db = null;
let firebaseReady = false;

export async function initFirebase() {
  const projectId = process.env.FIREBASE_PROJECT_ID;
  const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
  const privateKeyValue = process.env.FIREBASE_PRIVATE_KEY;
  const storageBucket = process.env.FIREBASE_STORAGE_BUCKET;

  if (!projectId && !clientEmail && !privateKeyValue) {
    return null;
  }
  if (!projectId || !clientEmail || !privateKeyValue) {
    throw new Error('FIREBASE_PROJECT_ID, FIREBASE_CLIENT_EMAIL, dan FIREBASE_PRIVATE_KEY harus diisi bersama');
  }

  const privateKey = normalizePrivateKey(privateKeyValue);

  if (getApps().length === 0) {
    initializeApp({
      credential: cert({
        projectId,
        clientEmail,
        privateKey,
      }),
      ...(storageBucket ? { storageBucket } : {}),
    });
  }

  firebaseReady = true;
  if (process.env.CLOUDFLARE_WORKERS === 'true') {
    return 'rest';
  }

  const { getFirestore } = await import('firebase-admin/firestore');
  db = getFirestore();
  return db;
}

export function getFirebaseAuth() {
  if (getApps().length === 0) {
    const error = new Error('Firebase Admin belum dikonfigurasi');
    error.status = 503;
    throw error;
  }
  return getAuth();
}

export function getDb() {
  return db;
}

export function isFirebaseReady() {
  return firebaseReady;
}

export function isStorageConfigured() {
  return Boolean(firebaseReady && process.env.FIREBASE_STORAGE_BUCKET && getApps().length > 0);
}

export async function uploadProductImageToStorage({ merchantId, filename, mimeType, buffer }) {
  if (!isStorageConfigured()) {
    const error = new Error(
      'Penyimpanan gambar Firebase Storage belum dikonfigurasi (FIREBASE_STORAGE_BUCKET belum diisi).'
    );
    error.status = 503;
    throw error;
  }
  const { getStorage } = await import('firebase-admin/storage');
  const bucket = getStorage().bucket(process.env.FIREBASE_STORAGE_BUCKET);
  const safeName = String(filename || 'produk').replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 60);
  const objectPath = `products/${merchantId}/${Date.now()}-${safeName}`;
  const file = bucket.file(objectPath);
  await file.save(buffer, {
    metadata: { contentType: mimeType, cacheControl: 'public, max-age=31536000' },
  });
  await file.makePublic();
  return `https://storage.googleapis.com/${bucket.name}/${encodeURI(objectPath)}`;
}
