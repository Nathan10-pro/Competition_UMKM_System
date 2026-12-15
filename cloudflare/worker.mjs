import { EventEmitter } from 'node:events';
import { Readable } from 'node:stream';
import app from '../apps/api/src/app.js';
import { initStore } from '../apps/api/src/lib/store.js';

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

function toBuffer(chunk, encoding) {
  if (chunk === null || chunk === undefined) return Buffer.alloc(0);
  if (Buffer.isBuffer(chunk)) return chunk;
  if (typeof chunk === 'string') return Buffer.from(chunk, encoding || 'utf8');
  if (chunk instanceof Uint8Array) return Buffer.from(chunk);
  return Buffer.from(String(chunk), 'utf8');
}

async function invokeExpress(expressApp, request) {
  const url = new URL(request.url);
  const headers = {};
  for (const [key, value] of request.headers.entries()) {
    headers[key.toLowerCase()] = value;
  }
  if (!headers.host) {
    headers.host = url.host;
  }

  const rawBytes =
    request.method !== 'GET' && request.method !== 'HEAD'
      ? new Uint8Array(await request.arrayBuffer())
      : new Uint8Array(0);
  const bodyBuffer = rawBytes.byteLength > 0 ? Buffer.from(rawBytes) : null;

  const req = new Readable({ read() {} });
  req.url = `${url.pathname}${url.search}`;
  req.originalUrl = req.url;
  req.method = request.method;
  req.httpVersion = '1.1';
  req.httpVersionMajor = 1;
  req.httpVersionMinor = 1;
  req.headers = headers;
  req.socket = {
    remoteAddress: headers['cf-connecting-ip'] || '127.0.0.1',
    encrypted: url.protocol === 'https:',
  };
  req.connection = req.socket;

  if (bodyBuffer) {
    req.push(bodyBuffer);
  }
  req.push(null);

  return new Promise((resolve, reject) => {
    const emitter = new EventEmitter();
    const headerMap = new Map();
    const chunks = [];
    let settled = false;

    const res = {
      statusCode: 200,
      statusMessage: '',
      headersSent: false,
      writableEnded: false,
      finished: false,
      locals: {},

      on: (...args) => emitter.on(...args),
      once: (...args) => emitter.once(...args),
      off: (...args) => emitter.off(...args),
      emit: (...args) => emitter.emit(...args),
      addListener: (...args) => emitter.addListener(...args),
      removeListener: (...args) => emitter.removeListener(...args),
      listeners: (...args) => emitter.listeners(...args),
      prependListener: (...args) => emitter.prependListener(...args),

      setHeader(name, value) {
        headerMap.set(String(name).toLowerCase(), { name: String(name), value });
        return res;
      },
      getHeader(name) {
        return headerMap.get(String(name).toLowerCase())?.value;
      },
      getHeaders() {
        const out = {};
        for (const [k, entry] of headerMap.entries()) {
          out[k] = entry.value;
        }
        return out;
      },
      getHeaderNames() {
        return Array.from(headerMap.keys());
      },
      hasHeader(name) {
        return headerMap.has(String(name).toLowerCase());
      },
      removeHeader(name) {
        headerMap.delete(String(name).toLowerCase());
      },
      appendHeader(name, value) {
        const key = String(name).toLowerCase();
        const existing = headerMap.get(key);
        if (!existing) {
          headerMap.set(key, { name: String(name), value });
        } else {
          const prev = Array.isArray(existing.value) ? existing.value : [existing.value];
          const next = Array.isArray(value) ? value : [value];
          headerMap.set(key, { name: existing.name, value: prev.concat(next) });
        }
        return res;
      },
      writeHead(code, statusMessageOrHeaders, maybeHeaders) {
        res.statusCode = code;
        let hdrs = null;
        if (typeof statusMessageOrHeaders === 'string') {
          res.statusMessage = statusMessageOrHeaders;
          hdrs = maybeHeaders;
        } else {
          hdrs = statusMessageOrHeaders;
        }
        if (hdrs && typeof hdrs === 'object') {
          for (const [k, v] of Object.entries(hdrs)) {
            res.setHeader(k, v);
          }
        }
        res.headersSent = true;
        return res;
      },
      flushHeaders() {
        res.headersSent = true;
      },
      cork() {},
      uncork() {},
      write(chunk, encoding, cb) {
        let callback = cb;
        let enc = encoding;
        if (typeof enc === 'function') {
          callback = enc;
          enc = undefined;
        }
        res.headersSent = true;
        const buf = toBuffer(chunk, enc);
        if (buf.length > 0) chunks.push(buf);
        if (typeof callback === 'function') callback();
        return true;
      },
      end(chunk, encoding, cb) {
        let callback = cb;
        let enc = encoding;
        if (typeof enc === 'function') {
          callback = enc;
          enc = undefined;
        }
        if (chunk !== undefined && chunk !== null && typeof chunk !== 'function') {
          const buf = toBuffer(chunk, enc);
          if (buf.length > 0) chunks.push(buf);
        }
        res.headersSent = true;
        res.writableEnded = true;
        res.finished = true;

        const outHeaders = new Headers();
        for (const entry of headerMap.values()) {
          if (Array.isArray(entry.value)) {
            for (const item of entry.value) {
              outHeaders.append(entry.name, String(item));
            }
          } else if (entry.value !== undefined) {
            outHeaders.set(entry.name, String(entry.value));
          }
        }

        emitter.emit('finish');
        if (typeof callback === 'function') callback();

        if (!settled) {
          settled = true;
          const noBody =
            request.method === 'HEAD' || res.statusCode === 204 || res.statusCode === 304;
          resolve(
            new Response(noBody ? null : Buffer.concat(chunks), {
              status: res.statusCode,
              headers: outHeaders,
            })
          );
        }
        return res;
      },
    };

    expressApp(req, res, (err) => {
      if (settled) return;
      settled = true;
      if (err) {
        reject(err);
      } else {
        resolve(new Response(JSON.stringify({ error: 'Endpoint tidak ditemukan' }), {
          status: 404,
          headers: { 'Content-Type': 'application/json; charset=utf-8' },
        }));
      }
    });
  });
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

      return invokeExpress(app, request);
    }

    return env.ASSETS.fetch(request);
  },
  async scheduled(controller, env) {
    loadEnvironment(env);
    if (!storeInitialized) {
      await initStore();
      storeInitialized = true;
    }
    const { expirePendingOrders } = await import('../apps/api/src/modules/orders/orders.service.js');
    await expirePendingOrders();
  },
};
