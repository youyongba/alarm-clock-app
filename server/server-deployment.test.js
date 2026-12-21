import test from 'node:test';
import assert from 'node:assert/strict';

test('server-web (Web Frontend + Shared Backend in one project) exports express app, ws server, and broadcast', async () => {
  const webModule = await import('./server-web.js');
  assert.ok(webModule.app);
  assert.ok(webModule.server);
  assert.ok(webModule.wss);
  assert.equal(typeof webModule.broadcast, 'function');
  assert.equal(typeof webModule.startServer, 'function');
});

test('server-web-backend alias exports valid express app and broadcast function', async () => {
  const webModule = await import('./server-web-backend.js');
  assert.ok(webModule.app);
  assert.ok(webModule.server);
  assert.ok(webModule.wss);
  assert.equal(typeof webModule.broadcast, 'function');
});

test('server-app (Mobile pure-frontend static/proxy host) does not spin up a duplicate backend WebSocketServer', async () => {
  const appModule = await import('./server-app.js');
  assert.ok(appModule.app);
  assert.ok(appModule.server);
  assert.equal(appModule.wss, undefined);
  assert.equal(appModule.broadcast, undefined);
  assert.equal(typeof appModule.BACKEND_URL, 'string');
  assert.equal(typeof appModule.startServer, 'function');
});

test('server-mobile compatibility export mirrors pure-frontend host', async () => {
  const mobileModule = await import('./server-mobile.js');
  assert.ok(mobileModule.app);
  assert.ok(mobileModule.server);
  assert.equal(mobileModule.wss, undefined);
  assert.equal(typeof mobileModule.startServer, 'function');
});
