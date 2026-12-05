import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import { fileURLToPath } from 'node:url';

import { initStore, store } from './lib/store.js';
import { errorHandler } from './middleware/error.js';

import authRoute from './modules/auth/auth.route.js';
import productsRoute from './modules/products/products.route.js';
import ordersRoute from './modules/orders/orders.route.js';
import cashflowRoute from './modules/cashflow/cashflow.route.js';
import collaborationRoute from './modules/collaboration/collaboration.route.js';
import curationRoute from './modules/curation/curation.route.js';

initStore();

const app = express();
const PORT = process.env.PORT || 4000;
const webRoot = fileURLToPath(new URL('../../web/', import.meta.url));
const allowedOrigins = (
  process.env.CORS_ORIGIN || 'http://localhost:5173,http://127.0.0.1:5173'
)
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean);
if (allowedOrigins.includes('*')) {
  throw new Error('CORS_ORIGIN harus berupa origin spesifik, bukan wildcard');
}

app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        'script-src': ["'self'", 'https://www.gstatic.com'],
        'connect-src': [
          "'self'",
          'https://identitytoolkit.googleapis.com',
          'https://securetoken.googleapis.com',
          'https://www.googleapis.com',
          'https://firebaseinstallations.googleapis.com',
        ],
      },
    },
  })
);
app.use(
  cors({
    origin: allowedOrigins,
  })
);
app.use(express.json({ limit: '1mb' }));
app.use(
  rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 300,
    standardHeaders: true,
    legacyHeaders: false,
  })
);
app.use(
  '/api/auth',
  rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 30,
    standardHeaders: true,
    legacyHeaders: false,
  })
);

// Health
app.get('/health', (req, res) => {
  res.json({
    status: 'ok',
    store: store.getMode(),
    time: new Date().toISOString(),
  });
});

// Routes
app.use('/api/auth', authRoute);
app.use('/api/products', productsRoute);
app.use('/api/orders', ordersRoute);
app.use('/api/cashflow', cashflowRoute);
app.use('/api/collaboration', collaborationRoute);
app.use('/api/curation', curationRoute);

app.get('/js/lib/firebase-config.js', (req, res, next) => {
  const firebaseConfig = {
    apiKey: process.env.FIREBASE_WEB_API_KEY,
    authDomain: process.env.FIREBASE_AUTH_DOMAIN,
    projectId: process.env.FIREBASE_PROJECT_ID,
    appId: process.env.FIREBASE_WEB_APP_ID,
  };
  if (Object.values(firebaseConfig).some((value) => !value)) return next();

  res.set('Cache-Control', 'no-store');
  res.type('application/javascript').send(`export const firebaseConfig = ${JSON.stringify(firebaseConfig)};`);
});

app.use(express.static(webRoot));

// 404
app.use((req, res) => {
  res.status(404).json({ error: 'Endpoint tidak ditemukan' });
});

app.use(errorHandler);

app.listen(PORT, () => {
  console.log(`KaryaLoka API running on http://localhost:${PORT}`);
  console.log(`Store mode: ${store.getMode()}`);
});
