import assert from 'node:assert/strict';
import { createPrivateKey, generateKeyPairSync } from 'node:crypto';
import test from 'node:test';
import { normalizePrivateKey } from './private-key.js';

test('normalizes quoted PEM and escaped newlines from environment values', () => {
  const { privateKey } = generateKeyPairSync('rsa', {
    modulusLength: 2048,
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    publicKeyEncoding: { type: 'spki', format: 'pem' },
  });
  const escaped = privateKey.replace(/\n/g, '\\n');

  const normalized = normalizePrivateKey(`"${escaped}",`);

  assert.equal(normalizePrivateKey(`"${privateKey}"`), privateKey.trim(), 'quoted PEM should be unwrapped');
  assert.equal(normalizePrivateKey(`'${escaped}'`), privateKey.trim(), 'escaped newlines should be restored');
  assert.doesNotThrow(() => createPrivateKey(normalized), 'a JSON-style trailing comma should be removed');
});
