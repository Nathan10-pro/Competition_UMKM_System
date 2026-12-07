import 'dotenv/config';
import app from './app.js';
import { initStore, store } from './lib/store.js';

const PORT = process.env.PORT || 4000;
await initStore();

app.listen(PORT, () => {
  console.log(`KaryaLoka API running on http://localhost:${PORT}`);
  console.log(`Store mode: ${store.getMode()}`);
});
