import { firebaseConfig } from './firebase-config.js';

const APP_SDK_URL = 'https://www.gstatic.com/firebasejs/11.10.0/firebase-app.js';
const AUTH_SDK_URL = 'https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js';
let modulesPromise;

async function getFirebaseModules() {
  const configured = ['apiKey', 'authDomain', 'projectId', 'appId'].every(
    (key) => firebaseConfig[key] && !firebaseConfig[key].startsWith('GANTI_')
  );
  if (!configured) {
    throw new Error('Konfigurasi Firebase Web belum diisi di js/lib/firebase-config.js');
  }

  if (!modulesPromise) {
    modulesPromise = Promise.all([import(APP_SDK_URL), import(AUTH_SDK_URL)])
      .then(([appSdk, authSdk]) => {
        const app = appSdk.getApps().length
          ? appSdk.getApps()[0]
          : appSdk.initializeApp(firebaseConfig);
        const auth = authSdk.getAuth(app);
        return auth.authStateReady().then(() => ({ app, auth, ...authSdk }));
      })
      .catch((error) => {
        modulesPromise = null;
        throw error;
      });
  }
  return modulesPromise;
}

export async function getFirebaseAuth() {
  return (await getFirebaseModules()).auth;
}

export async function getIdToken() {
  try {
    const auth = await getFirebaseAuth();
    return auth.currentUser ? await auth.currentUser.getIdToken() : null;
  } catch (error) {
    if (error.message.startsWith('Konfigurasi Firebase Web belum diisi')) return null;
    throw error;
  }
}

export async function createUserWithEmailAndPassword(email, password) {
  const { auth, createUserWithEmailAndPassword: createUser } = await getFirebaseModules();
  return createUser(auth, email, password);
}

export async function deleteUser(user) {
  const { deleteUser: deleteFirebaseUser } = await getFirebaseModules();
  return deleteFirebaseUser(user);
}

export async function sendEmailVerification(user) {
  const { sendEmailVerification: sendVerification } = await getFirebaseModules();
  return sendVerification(user);
}

export async function sendPasswordResetEmail(email) {
  const { auth, sendPasswordResetEmail: sendReset } = await getFirebaseModules();
  return sendReset(auth, email);
}

export async function signInWithEmailAndPassword(email, password) {
  const { auth, signInWithEmailAndPassword: signIn } = await getFirebaseModules();
  return signIn(auth, email, password);
}

export async function signOut() {
  const { auth, signOut: firebaseSignOut } = await getFirebaseModules();
  return firebaseSignOut(auth);
}

export async function updateProfile(user, profile) {
  const { updateProfile: updateFirebaseProfile } = await getFirebaseModules();
  return updateFirebaseProfile(user, profile);
}
