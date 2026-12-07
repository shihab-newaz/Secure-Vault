import fs from 'node:fs';
import path from 'node:path';
import { app, BrowserWindow, clipboard, dialog, ipcMain, Menu, powerMonitor, protocol, session, shell } from 'electron';

import type { LockReason } from '../shared/api';
import { APP_ORIGIN, APP_SCHEME, CONTENT_SECURITY_POLICY, isAppUrl, resolveAppFile } from './appUrl';
import { startAutoLock } from './autoLock';
import { registerIpc } from './ipc';
import { Vault } from './vault/vault';

const CLIPBOARD_CLEAR_MS = 30_000;
const MAX_IMPORT_FILE_BYTES = 20 * 1024 * 1024;
const VAULT_FILE = 'vault.securevault';

protocol.registerSchemesAsPrivileged([{ scheme: APP_SCHEME, privileges: { standard: true, secure: true } }]);

// Every renderer is sandboxed, including any created by mistake.
app.enableSandbox();

if (!app.requestSingleInstanceLock()) {
  // Two copies would fight over the same vault file.
  app.quit();
}

const rendererDir = path.join(__dirname, '..', 'renderer');
let vault: Vault;
let mainWindow: BrowserWindow | null = null;

function notifyLocked(reason: LockReason): void {
  mainWindow?.webContents.send('vault:locked', reason);
}

function lockVault(reason: LockReason): void {
  if (vault.getState() !== 'unlocked') return;
  vault.lock(reason);
  notifyLocked(reason);
}

let clipboardTimer: NodeJS.Timeout | undefined;
async function copySecret(value: string): Promise<void> {
  await clipboard.writeText(value);
  clearTimeout(clipboardTimer);
  clipboardTimer = setTimeout(() => {
    // Leave the clipboard alone if the user has copied something else since.
    void clipboard.readText().then((current) => {
      if (current === value) clipboard.clear();
    });
  }, CLIPBOARD_CLEAR_MS);
}

function hardenSession(ses: Electron.Session): void {
  // The UI needs no web permissions: copying happens in the main process.
  ses.setPermissionRequestHandler((_wc, _permission, callback) => callback(false));
  ses.setPermissionCheckHandler(() => false);
  // SecureVault never touches the network. Cancel anything not served by the app itself.
  ses.webRequest.onBeforeRequest((details, callback) => {
    const allowed = isAppUrl(details.url) || (!app.isPackaged && details.url.startsWith('devtools://'));
    callback({ cancel: !allowed });
  });
  ses.protocol.handle(APP_SCHEME, async (request) => {
    const target = resolveAppFile(request.url, rendererDir);
    if (!target) return new Response('Not found', { status: 404 });
    try {
      const body = await fs.promises.readFile(target.file);
      return new Response(body, {
        headers: {
          'content-type': target.mime,
          'content-security-policy': CONTENT_SECURITY_POLICY,
          'x-content-type-options': 'nosniff',
        },
      });
    } catch {
      return new Response('Not found', { status: 404 });
    }
  });
}

function hardenWebContents(contents: Electron.WebContents): void {
  contents.on('will-navigate', (event, url) => {
    if (!isAppUrl(url)) event.preventDefault();
  });
  contents.on('will-redirect', (event, url) => {
    if (!isAppUrl(url)) event.preventDefault();
  });
  contents.setWindowOpenHandler(({ url }) => {
    // Links to websites open in the user's browser, never inside the app.
    try {
      const u = new URL(url);
      if (u.protocol === 'https:' && !u.username && !u.password) void shell.openExternal(url);
    } catch {
      // ignore malformed URLs
    }
    return { action: 'deny' };
  });
  contents.on('will-attach-webview', (event) => event.preventDefault());
}

function createWindow(ses: Electron.Session): void {
  mainWindow = new BrowserWindow({
    width: 1180,
    height: 780,
    minWidth: 860,
    minHeight: 560,
    title: 'SecureVault',
    backgroundColor: '#f3f4f1',
    show: false,
    webPreferences: {
      session: ses,
      preload: path.join(__dirname, '..', 'preload', 'preload.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      nodeIntegrationInSubFrames: false,
      webSecurity: true,
      allowRunningInsecureContent: false,
      webviewTag: false,
      spellcheck: false,
      navigateOnDragDrop: false,
      devTools: !app.isPackaged,
    },
  });
  hardenWebContents(mainWindow.webContents);
  mainWindow.once('ready-to-show', () => mainWindow?.show());
  mainWindow.on('closed', () => {
    mainWindow = null;
  });
  void mainWindow.loadURL(`${APP_ORIGIN}/`);
}

function buildMenu(): void {
  const isMac = process.platform === 'darwin';
  const template: Electron.MenuItemConstructorOptions[] = [
    ...(isMac ? [{ role: 'appMenu' as const }] : []),
    {
      label: 'Vault',
      submenu: [
        { label: 'Lock', accelerator: 'CmdOrCtrl+L', click: () => lockVault('manual') },
        { type: 'separator' },
        isMac ? { role: 'close' } : { role: 'quit' },
      ],
    },
    { role: 'editMenu' },
    {
      label: 'View',
      submenu: [
        ...(app.isPackaged ? [] : [{ role: 'reload' as const }, { role: 'toggleDevTools' as const }, { type: 'separator' as const }]),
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

function fileDialogParent(): BrowserWindow | undefined {
  return mainWindow ?? undefined;
}

app.on('web-contents-created', (_event, contents) => {
  // Defence in depth for any web contents, not only the main window.
  contents.on('will-attach-webview', (event) => event.preventDefault());
  contents.setWindowOpenHandler(() => ({ action: 'deny' }));
});

app.on('second-instance', () => {
  if (!mainWindow) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.focus();
});

void app.whenReady().then(() => {
  vault = new Vault(path.join(app.getPath('userData'), VAULT_FILE));
  const ses = session.fromPartition('securevault');
  hardenSession(ses);

  registerIpc(
    ipcMain,
    {
      vault,
      async chooseSavePath({ title, defaultName, filters }) {
        const parent = fileDialogParent();
        const options = { title, defaultPath: path.join(app.getPath('documents'), defaultName), filters };
        const result = parent ? await dialog.showSaveDialog(parent, options) : await dialog.showSaveDialog(options);
        return result.canceled || !result.filePath ? null : result.filePath;
      },
      async chooseOpenPath({ title, filters }) {
        const parent = fileDialogParent();
        const options = { title, filters, properties: ['openFile' as const] };
        const result = parent ? await dialog.showOpenDialog(parent, options) : await dialog.showOpenDialog(options);
        return result.canceled ? null : (result.filePaths[0] ?? null);
      },
      async readTextFile(file) {
        const { size } = await fs.promises.stat(file);
        if (size > MAX_IMPORT_FILE_BYTES) throw new Error('File too large');
        return fs.promises.readFile(file, 'utf8');
      },
      async writeTextFile(file, contents) {
        await fs.promises.writeFile(file, contents, { mode: 0o600 });
      },
      copySecret,
      onLocked: () => notifyLocked('manual'),
    },
    (url) => isAppUrl(url),
  );

  startAutoLock(powerMonitor, lockVault);
  buildMenu();
  createWindow(ses);

  app.on('activate', () => {
    if (!mainWindow) createWindow(ses);
  });
});

app.on('window-all-closed', () => {
  // Closing the window always locks; on macOS the app stays in the dock.
  lockVault('quit');
  if (process.platform !== 'darwin') app.quit();
});

app.on('before-quit', () => {
  if (!vault) return;
  lockVault('quit');
  vault.close();
});
