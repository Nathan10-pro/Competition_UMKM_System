import assert from 'node:assert/strict';
import test from 'node:test';
import { createRateLimit } from './rate-limit.js';

function createResponse() {
  return {
    headers: {},
    set(name, value) {
      if (typeof name === 'object') Object.assign(this.headers, name);
      else this.headers[name] = value;
      return this;
    },
    status(statusCode) {
      this.statusCode = statusCode;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    },
  };
}

test('rate limit blocks excess requests per client without affecting other clients', () => {
  const limit = createRateLimit({ max: 1, windowMs: 60_000 });
  let nextCalls = 0;
  const firstResponse = createResponse();
  limit({ headers: { 'cf-connecting-ip': '192.0.2.1' } }, firstResponse, () => nextCalls++);

  const blockedResponse = createResponse();
  limit({ headers: { 'cf-connecting-ip': '192.0.2.1' } }, blockedResponse, () => nextCalls++);

  const otherClientResponse = createResponse();
  limit({ headers: { 'cf-connecting-ip': '192.0.2.2' } }, otherClientResponse, () => nextCalls++);

  assert.equal(nextCalls, 2);
  assert.equal(blockedResponse.statusCode, 429);
  assert.equal(blockedResponse.headers['Retry-After'] > 0, true);
  assert.equal(otherClientResponse.statusCode, undefined);
});
