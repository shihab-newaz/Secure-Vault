'use strict';

// Browser-side hardening for the vault window. Everything here is enforced in
// the main process, so a compromised renderer cannot undo it.

const { shell } = require('electron');

/** True when `url` is exactly on the backend's origin. */
function isAppUrl(url, origin) {
  try {
    return new URL(url).origin === origin;
  } catch {
    return false;
  }
}

function isSafeExternalUrl(url) {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && !u.username && !u.password;
  } catch {
    return false;
  }
}

// Clipboard writes are the only web permission the UI needs (Copy buttons).
const ALLOWED_PERMISSIONS = new Set(['clipboard-sanitized-write']);

/**
 * @param {import('electron').Session} ses
 * @param {string} origin
 */
function hardenSession(ses, origin) {
  ses.setPermissionRequestHandler((wc, permission, callback, details) => {
    const requester = details.requestingUrl || wc.getURL();
    callback(ALLOWED_PERMISSIONS.has(permission) && isAppUrl(requester, origin));
  });
  ses.setPermissionCheckHandler((wc, permission, requestingOrigin) => {
    return ALLOWED_PERMISSIONS.has(permission) && requestingOrigin === origin;
  });

  // The vault never talks to the network. Block every request that is not to the
  // local backend (this also drops the web build's Google Fonts, which fall back
  // to system fonts) so a renderer bug cannot exfiltrate data.
  ses.webRequest.onBeforeRequest((details, callback) => {
    const { url } = details;
    // isAppUrl also matches blob: URLs minted by our own page (recovery-code download).
    const allowed = isAppUrl(url, origin) || url.startsWith('devtools://') || url.startsWith('data:');
    callback({ cancel: !allowed });
  });

  // Account export uses a download; only allow it from our own origin and always ask where to save.
  ses.on('will-download', (event, item) => {
    if (!isAppUrl(item.getURL(), origin)) {
      event.preventDefault();
      return;
    }
    item.setSaveDialogOptions({ title: 'Save SecureVault export' });
  });
}

/**
 * @param {import('electron').WebContents} contents
 * @param {string} origin
 */
function hardenWebContents(contents, origin) {
  contents.on('will-navigate', (event, url) => {
    if (!isAppUrl(url, origin)) event.preventDefault();
  });
  contents.on('will-redirect', (event, url) => {
    if (!isAppUrl(url, origin)) event.preventDefault();
  });
  contents.setWindowOpenHandler(({ url }) => {
    // Links to the outside world open in the user's browser, never in-app.
    if (isSafeExternalUrl(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  contents.on('will-attach-webview', (event) => event.preventDefault());
}

module.exports = { hardenSession, hardenWebContents, isAppUrl, isSafeExternalUrl };
