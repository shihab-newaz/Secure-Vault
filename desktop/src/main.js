'use strict';

const path = require('node:path');
const { app, BrowserWindow, Menu, clipboard, dialog, ipcMain, safeStorage, session } = require('electron');

const { startBackend, sidecarPath } = require('./backend');
const { loadOrCreateVaultKey, KeystoreError, DB_FILE } = require('./keystore');
const { hardenSession, hardenWebContents, isAppUrl } = require('./security');

const CLIPBOARD_CLEAR_MS = 30_000;

// Every renderer is sandboxed, including any created by mistake.
app.enableSandbox();

if (!app.requestSingleInstanceLock()) {
  // A second copy would fight over the same database file.
  app.quit();
}

/** @type {{ origin: string, stop: () => Promise<void> } | null} */
let backend = null;
/** @type {BrowserWindow | null} */
let mainWindow = null;
let quitting = false;

function resourcePath(...parts) {
  return app.isPackaged
    ? path.join(process.resourcesPath, ...parts)
    : path.join(__dirname, '..', ...parts);
}

function backendBinary() {
  return sidecarPath({
    packaged: app.isPackaged,
    platform: process.platform,
    arch: process.arch,
    resourcesPath: process.resourcesPath,
    desktopDir: path.join(__dirname, '..'),
  });
}

function uiDir() {
  return app.isPackaged ? resourcePath('ui') : path.join(__dirname, '..', '..', 'frontend', 'dist');
}

function buildMenu() {
  const isMac = process.platform === 'darwin';
  /** @type {Electron.MenuItemConstructorOptions[]} */
  const template = [
    ...(isMac ? [{ role: 'appMenu' }] : []),
    { role: 'fileMenu' },
    { role: 'editMenu' },
    {
      label: 'View',
      submenu: [
        { role: 'reload' },
        ...(app.isPackaged ? [] : [{ role: 'toggleDevTools' }]),
        { type: 'separator' },
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' },
      ],
    },
    { role: 'windowMenu' },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function registerIpc() {
  let clearTimer = null;
  ipcMain.handle('clipboard:schedule-clear', (event) => {
    // Only our own page may use the bridge.
    if (!backend || !isAppUrl(event.senderFrame?.url ?? '', backend.origin)) return false;
    const snapshot = clipboard.readText();
    if (!snapshot) return false;
    clearTimeout(clearTimer);
    clearTimer = setTimeout(() => {
      // Do not wipe something the user copied afterwards.
      if (clipboard.readText() === snapshot) clipboard.clear();
    }, CLIPBOARD_CLEAR_MS);
    return true;
  });
}

function createWindow(origin) {
  // A non-"persist:" partition lives in memory only, so the session cookie is
  // gone when the app quits: every launch requires the master password.
  const ses = session.fromPartition('securevault');
  hardenSession(ses, origin);

  mainWindow = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 900,
    minHeight: 600,
    title: 'SecureVault',
    backgroundColor: '#09090b',
    show: false,
    webPreferences: {
      session: ses,
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      nodeIntegrationInSubFrames: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      webviewTag: false,
      spellcheck: false,
      navigateOnDragDrop: false,
      devTools: !app.isPackaged,
    },
  });

  hardenWebContents(mainWindow.webContents, origin);
  mainWindow.once('ready-to-show', () => mainWindow?.show());
  mainWindow.on('closed', () => {
    mainWindow = null;
  });
  mainWindow.loadURL(`${origin}/`);
}

async function boot() {
  const dataDir = app.getPath('userData');
  let key;
  try {
    key = await loadOrCreateVaultKey(safeStorage, dataDir, {
      allowWeakKeystore: process.env.SECUREVAULT_ALLOW_WEAK_KEYSTORE === '1',
    });
  } catch (err) {
    const message = err instanceof KeystoreError ? err.message : `Unexpected error: ${err.message}`;
    dialog.showErrorBox('SecureVault cannot unlock its key', message);
    app.exit(1);
    return;
  }

  try {
    backend = await startBackend({
      binary: backendBinary(),
      dbPath: path.join(dataDir, DB_FILE),
      uiDir: uiDir(),
      key,
      log: (line) => {
        if (!app.isPackaged) console.log(`[backend] ${line}`);
      },
    });
  } catch (err) {
    dialog.showErrorBox('SecureVault failed to start', err.message);
    app.exit(1);
    return;
  } finally {
    key = undefined;
  }

  backend.child.once('exit', (code) => {
    if (quitting) return;
    dialog.showErrorBox('SecureVault stopped', `The vault service exited unexpectedly (code ${code}).`);
    app.exit(1);
  });

  createWindow(backend.origin);
}

app.on('web-contents-created', (_event, contents) => {
  // Defence in depth for any web contents, not just the main window.
  contents.on('will-attach-webview', (event) => event.preventDefault());
  contents.setWindowOpenHandler(() => ({ action: 'deny' }));
});

app.on('second-instance', () => {
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  }
});

app.whenReady().then(() => {
  buildMenu();
  registerIpc();
  boot();

  app.on('activate', () => {
    if (!mainWindow && backend) createWindow(backend.origin);
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('before-quit', (event) => {
  if (quitting || !backend) return;
  event.preventDefault();
  quitting = true;
  backend.stop().finally(() => app.quit());
});
