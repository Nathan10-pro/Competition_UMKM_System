const MAX_CLIENTS = 10_000;

export function createRateLimit({ max, windowMs }) {
  const clients = new Map();

  return (req, res, next) => {
    const key =
      (typeof req.headers['cf-connecting-ip'] === 'string' && req.headers['cf-connecting-ip']) ||
      req.ip ||
      '127.0.0.1';
    const now = Date.now();
    let client = clients.get(key);

    if (!client || client.resetAt <= now) {
      client = { count: 0, resetAt: now + windowMs };
    }

    client.count += 1;
    clients.delete(key);
    clients.set(key, client);
    if (clients.size > MAX_CLIENTS) {
      clients.delete(clients.keys().next().value);
    }

    const retryAfter = Math.max(0, Math.ceil((client.resetAt - now) / 1000));
    res.set({
      'RateLimit-Policy': `${max};w=${Math.ceil(windowMs / 1000)}`,
      'RateLimit-Limit': String(max),
      'RateLimit-Remaining': String(Math.max(0, max - client.count)),
      'RateLimit-Reset': String(retryAfter),
    });

    if (client.count > max) {
      res.set('Retry-After', String(retryAfter));
      return res.status(429).json({ error: 'Terlalu banyak permintaan, coba lagi nanti.' });
    }

    next();
  };
}
