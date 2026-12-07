'use strict';

// Starts and stops the Go API as a child process bound to 127.0.0.1.

const { spawn } = require('node:child_process');
const path = require('node:path');
const readline = require('node:readline');

const READY_PREFIX = 'SECUREVAULT_READY ';
const START_TIMEOUT_MS = 20_000;

// Only pass through what the Go runtime needs; never leak the parent's secrets.
const PASSTHROUGH_ENV = ['PATH', 'HOME', 'USERPROFILE', 'SYSTEMROOT', 'TMPDIR', 'TEMP', 'TMP', 'LANG'];

const OS_NAMES = { darwin: 'mac', win32: 'win', linux: 'linux' };

/**
 * Where the sidecar executable lives.
 *
 * Packaged macOS apps keep it in Contents/MacOS, where Apple expects helper
 * executables so they are signed and notarized as code. Windows and Linux keep it
 * in resources/bin. Unpackaged runs use desktop/build/bin/<os>-<arch>/, written by
 * scripts/build-backend.mjs.
 *
 * @param {{ packaged: boolean, platform: string, arch: string, resourcesPath?: string, desktopDir: string }} opts
 */
function sidecarPath({ packaged, platform, arch, resourcesPath, desktopDir }) {
  const name = platform === 'win32' ? 'securevault-server.exe' : 'securevault-server';
  if (!packaged) return path.join(desktopDir, 'build', 'bin', `${OS_NAMES[platform]}-${arch}`, name);
  if (platform === 'darwin') return path.join(resourcesPath, '..', 'MacOS', name);
  return path.join(resourcesPath, 'bin', name);
}

/**
 * @param {{ binary: string, dbPath: string, uiDir: string, key: string, log?: (line: string) => void }} opts
 * @returns {Promise<{ origin: string, stop: () => Promise<void>, child: import('node:child_process').ChildProcess }>}
 */
function startBackend({ binary, dbPath, uiDir, key, log = () => {} }) {
  const env = {};
  for (const name of PASSTHROUGH_ENV) {
    if (process.env[name]) env[name] = process.env[name];
  }
  Object.assign(env, {
    DESKTOP_MODE: 'true',
    SQLITE_PATH: dbPath,
    STATIC_DIR: uiDir,
  });

  const child = spawn(binary, [], {
    env,
    stdio: ['pipe', 'pipe', 'pipe'],
    windowsHide: true,
  });

  // The key goes over stdin. stdin then stays open: when this process dies the
  // pipe closes and the backend shuts itself down.
  child.stdin.write(`${key}\n`);

  const stderr = readline.createInterface({ input: child.stderr });
  stderr.on('line', (line) => log(line));

  return new Promise((resolve, reject) => {
    let settled = false;
    const fail = (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      child.kill();
      reject(err);
    };

    const timer = setTimeout(() => fail(new Error('Backend did not start in time.')), START_TIMEOUT_MS);

    child.once('error', fail);
    child.once('exit', (code, signal) => fail(new Error(`Backend exited during startup (code ${code}, signal ${signal}).`)));

    const stdout = readline.createInterface({ input: child.stdout });
    stdout.on('line', (line) => {
      if (settled || !line.startsWith(READY_PREFIX)) {
        log(line);
        return;
      }
      const origin = line.slice(READY_PREFIX.length).trim();
      let url;
      try {
        url = new URL(origin);
      } catch {
        fail(new Error(`Backend reported an invalid address: ${origin}`));
        return;
      }
      if (url.protocol !== 'http:' || url.hostname !== '127.0.0.1' || !url.port) {
        fail(new Error(`Backend is not bound to loopback: ${origin}`));
        return;
      }
      settled = true;
      clearTimeout(timer);
      child.removeAllListeners('exit');
      resolve({ origin: url.origin, child, stop: () => stopBackend(child) });
    });
  });
}

/** Graceful stop: close stdin, then escalate if it lingers. */
function stopBackend(child) {
  return new Promise((resolve) => {
    if (child.exitCode !== null || child.signalCode !== null) {
      resolve();
      return;
    }
    const force = setTimeout(() => child.kill('SIGKILL'), 5000);
    child.once('exit', () => {
      clearTimeout(force);
      resolve();
    });
    child.stdin.end();
    if (process.platform !== 'win32') child.kill('SIGTERM');
  });
}

module.exports = { startBackend, sidecarPath, READY_PREFIX };
