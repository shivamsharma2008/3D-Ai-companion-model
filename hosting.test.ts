import test from 'node:test';
import assert from 'node:assert/strict';
import { sessions, allowedHost, rateLimiter } from '../server/hosting.mjs';
test('session works across instances but rejects tampering, expiry and another host', () => {
  const a = sessions('a'.repeat(64), 1000), b = sessions('a'.repeat(64), 1000);
  const token = a.issue('elaina.vercel.app', 1000);
  assert.equal(b.verify(token, 'elaina.vercel.app', 1500), true);
  assert.equal(b.verify(token + 'x', 'elaina.vercel.app', 1500), false);
  assert.equal(b.verify(token, 'evil.example', 1500), false);
  assert.equal(b.verify(token, 'elaina.vercel.app', 2000), false);
  assert.equal(sessions('b'.repeat(64)).verify(token, 'elaina.vercel.app', 1500), false);
});
test('host validation keeps local and deployed hosts separate', () => {
  assert.equal(allowedHost('localhost:5173', false), true);
  assert.equal(allowedHost('evil.example', false), false);
  assert.equal(allowedHost('preview.vercel.app', true, { VERCEL_URL: 'preview.vercel.app' }), true);
  assert.equal(allowedHost('evil.vercel.app', true, { VERCEL_URL: 'preview.vercel.app' }), false);
  assert.equal(allowedHost('localhost:5173', true, {}), false);
});
test('rate limit bounds requests, isolates clients and resets', () => {
  const allow = rateLimiter(2, 1000);
  assert.equal(allow('a', 0), true);
  assert.equal(allow('a', 0), true);
  assert.equal(allow('a', 0), false);
  assert.equal(allow('b', 0), true);
  assert.equal(allow('a', 1000), true);
});
