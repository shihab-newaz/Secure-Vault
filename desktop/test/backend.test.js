'use strict';

// Tests for the sidecar launcher. The integration tests run against the real Go
// sidecar: run `npm run build:backend` and `npm run build:ui` first, or they are
// skipped. The sidecar path test needs no build.

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');

const { startBackend, sidecarPath } = require('../src/backend');

const binary = sidecarPath({
  packaged: false,
  platform: process.platform,
  arch: process.arch,
  desktopDir: path.join(__dirname, '..'),
});
const uiDir = path.join(__dirname, '..', '..', 'frontend', 'dist');
const haveBuild = fs.existsSync(binary) && fs.existsSync(path.join(uiDir, 'index.html'));

function get(url, headers = {}) {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const req = http.request(
      { host: u.hostname, port: u.port, path: u.pathname, method: 'GET', headers },
      (res) => {
        let body = '';
        res.on('data', (c) => (body += c));
        res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body }));
      },
    );
    req.on('error', reject);
    req.end();
  });
}

test('sidecar starts on loopback, serves UI + API, guards Host, and stops', { skip: !haveBuild && 'build the backend and UI first' }, async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sv-backend-'));
  const dbPath = path.join(dataDir, 'vault.db');
  const key = crypto.randomBytes(32).toString('base64');

  const be = await startBackend({ binary, dbPath, uiDir, key });
  try {
    assert.match(be.origin, /^http:\/\/127\.0\.0\.1:\d+$/);

    const index = await get(`${be.origin}/`);
    assert.equal(index.status, 200);
    assert.match(index.body, /<div id="root">/);
    assert.match(index.headers['content-security-policy'], /default-src 'self'/);

    const spa = await get(`${be.origin}/some/client/route`);
    assert.equal(spa.status, 200, 'unknown paths fall back to index.html');

    const status = await get(`${be.origin}/api/auth/status`);
    assert.equal(status.status, 200);
    assert.deepEqual(JSON.parse(status.body), { initialized: false });

    const missingApi = await get(`${be.origin}/api/nope`);
    assert.equal(missingApi.status, 404);

    const rebinding = await get(`${be.origin}/api/auth/status`, { Host: 'attacker.example' });
    assert.equal(rebinding.status, 421, 'DNS-rebinding Host is rejected');

    if (process.platform !== 'win32') {
      assert.equal(fs.statSync(dbPath).mode & 0o777, 0o600);
    }
    assert.ok(!fs.readFileSync(dbPath).includes(Buffer.from(key)), 'key is never written to the database');
  } finally {
    await be.stop();
  }
  assert.notEqual(be.child.exitCode ?? be.child.signalCode, null, 'process exited');
});

test('sidecar refuses to start without a key', { skip: !haveBuild && 'build the backend and UI first' }, async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sv-backend-'));
  await assert.rejects(startBackend({ binary, dbPath: path.join(dataDir, 'vault.db'), uiDir, key: '' }));
});

test('sidecar path: Contents/MacOS on packaged macOS, resources/bin elsewhere, per-arch in dev', () => {
  const res = path.join('/Apps', 'SecureVault.app', 'Contents', 'Resources');
  assert.equal(
    sidecarPath({ packaged: true, platform: 'darwin', arch: 'arm64', resourcesPath: res, desktopDir: '/d' }),
    path.join('/Apps', 'SecureVault.app', 'Contents', 'MacOS', 'securevault-server'),
  );
  assert.equal(
    sidecarPath({ packaged: true, platform: 'win32', arch: 'x64', resourcesPath: '/r', desktopDir: '/d' }),
    path.join('/r', 'bin', 'securevault-server.exe'),
  );
  assert.equal(
    sidecarPath({ packaged: true, platform: 'linux', arch: 'x64', resourcesPath: '/r', desktopDir: '/d' }),
    path.join('/r', 'bin', 'securevault-server'),
  );
  assert.equal(
    sidecarPath({ packaged: false, platform: 'darwin', arch: 'x64', desktopDir: '/d' }),
    path.join('/d', 'build', 'bin', 'mac-x64', 'securevault-server'),
  );
});
