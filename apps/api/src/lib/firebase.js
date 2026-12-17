import { cert, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { normalizePrivateKey } from './private-key.js';

let db = null;
let firebaseReady = false;

export async function initFirebase() {
  const projectId = process.env.FIREBASE_PROJECT_ID;
  const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
  const privateKeyValue = process.env.FIREBASE_PRIVATE_KEY;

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
