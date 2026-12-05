import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';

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

app.use(helmet());
app.use(
  cors({
    origin: process.env.CORS_ORIGIN || 'http://localhost:5173',
    credentials: true,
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

// 404
app.use((req, res) => {
  res.status(404).json({ error: 'Endpoint tidak ditemukan' });
});

app.use(errorHandler);

app.listen(PORT, () => {
  console.log(`KaryaLoka API running on http://localhost:${PORT}`);
  console.log(`Store mode: ${store.getMode()}`);
});
