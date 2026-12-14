import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';

test('cloud HTML never validates an older deployment by its normalized timestamp', async () => {
  process.env.VERCEL = '1';
  process.env.ELAINA_SESSION_SECRET = 'deployment-test-only-not-a-real-secret';
  const {default: server} = await import('../server/index.mjs');
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const host = `127.0.0.1:${server.address().port}`;
  process.env.VERCEL_URL = host;
  try {
    for (const route of ['/', '/refreshed-page']) {
      const response = await fetch(`http://${host}${route}`, {
        headers: {'If-None-Match': 'W/"28f-1668f272800"', 'If-Modified-Since': 'Sat, 20 Oct 2018 01:46:40 GMT'},
      });
      assert.equal(response.status, 200);
      assert.equal(response.headers.get('cache-control'), 'no-store');
      assert.equal(response.headers.get('etag'), null);
      assert.equal(response.headers.get('last-modified'), null);
      assert.match(await response.text(), /<div id="root">/);
    }
  } finally {
    server.closeAllConnections();
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
});
