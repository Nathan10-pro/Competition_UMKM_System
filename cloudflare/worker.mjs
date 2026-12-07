import serverless from 'serverless-http';
import app from '../apps/api/src/app.js';
import { initStore } from '../apps/api/src/lib/store.js';

const handleApi = serverless(app);
let storeInitialized = false;

function loadEnvironment(env) {
  for (const [key, value] of Object.entries(env)) {
    if (typeof value === 'string') {
      process.env[key] = value;
    }
  }
}

function getFirebaseWebConfig(env) {
  const config = {
    apiKey: env.FIREBASE_WEB_API_KEY,
    authDomain: env.FIREBASE_AUTH_DOMAIN,
    projectId: env.FIREBASE_PROJECT_ID,
    appId: env.FIREBASE_WEB_APP_ID,
  };
  return Object.values(config).every(Boolean) ? config : null;
}

function toLambdaEvent(request) {
  const url = new URL(request.url);
  return request.text().then((body) => ({
    version: '2.0',
    rawPath: url.pathname,
    rawQueryString: url.search.slice(1),
    headers: Object.fromEntries(request.headers),
    requestContext: {
      http: {
        method: request.method,
        sourceIp: request.headers.get('cf-connecting-ip') || '127.0.0.1',
      },
    },
    body: body || undefined,
    isBase64Encoded: false,
  }));
}

export default {
  async fetch(request, env) {
    loadEnvironment(env);

    const url = new URL(request.url);
    if (url.pathname === '/js/lib/firebase-config.js') {
      const config = getFirebaseWebConfig(env);
      if (!config) {
        return new Response('Firebase Web configuration is missing.', { status: 503 });
      }
      return new Response(`export const firebaseConfig = ${JSON.stringify(config)};`, {
        headers: {
          'Cache-Control': 'no-store',
          'Content-Type': 'application/javascript; charset=utf-8',
        },
      });
    }

    if (url.pathname === '/health' || url.pathname.startsWith('/api/')) {
      if (!storeInitialized) {
        await initStore();
        storeInitialized = true;
      }

      const event = await toLambdaEvent(request);
      const result = await handleApi(event, {});
      return new Response(result.body, {
        status: result.statusCode,
        headers: result.headers,
      });
    }

    return env.ASSETS.fetch(request);
  },
};
