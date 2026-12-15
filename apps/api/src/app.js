import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { fileURLToPath } from 'node:url';

import { store } from './lib/store.js';
import { errorHandler } from './middleware/error.js';
import { createRateLimit } from './middleware/rate-limit.js';

import authRoute from './modules/auth/auth.route.js';
import productsRoute from './modules/products/products.route.js';
import ordersRoute from './modules/orders/orders.route.js';
import cashflowRoute from './modules/cashflow/cashflow.route.js';
import collaborationRoute from './modules/collaboration/collaboration.route.js';
import curationRoute from './modules/curation/curation.route.js';
import merchantsRoute from './modules/merchants/merchants.route.js';
import paymentsRoute from './modules/payments/payments.route.js';
import adminRoute from './modules/admin/admin.route.js';
import reportsRoute from './modules/reports/reports.route.js';

const app = express();
const webRoot = fileURLToPath(new URL('../../web/', import.meta.url));
function isAllowedOrigin(origin) {
  const allowedOrigins = (
    process.env.CORS_ORIGIN || 'http://localhost:5173,http://127.0.0.1:5173'
  )
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean);
  if (allowedOrigins.includes('*')) {
    throw new Error('CORS_ORIGIN harus berupa origin spesifik, bukan wildcard');
  }
  return !origin || allowedOrigins.includes(origin);
}

app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        'script-src': ["'self'", 'https://www.gstatic.com'],
        'img-src': ["'self'", 'data:', 'blob:', 'https:'],
        'frame-src': ["'self'", 'blob:'],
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
    origin: (origin, callback) => callback(null, isAllowedOrigin(origin)),
  })
);
app.use(express.json({ limit: '1mb' }));
app.use(createRateLimit({ windowMs: 15 * 60 * 1000, max: 300 }));
app.use('/api/auth', createRateLimit({ windowMs: 15 * 60 * 1000, max: 30 }));

app.get('/health', (req, res) => {
  res.json({
    status: 'ok',
    store: store.getMode(),
    time: new Date().toISOString(),
  });
});

app.use('/api/auth', authRoute);
app.use('/api/products', productsRoute);
app.use('/api/orders', ordersRoute);
app.use('/api/cashflow', cashflowRoute);
app.use('/api/collaboration', collaborationRoute);
app.use('/api/curation', curationRoute);
app.use('/api/merchants', merchantsRoute);
app.use('/api/payments', paymentsRoute);
app.use('/api/admin', adminRoute);
app.use('/api/reports', reportsRoute);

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

app.use((req, res) => {
  res.status(404).json({ error: 'Endpoint tidak ditemukan' });
});

app.use(errorHandler);

export default app;
