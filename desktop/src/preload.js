'use strict';

// The only bridge between the sandboxed UI and the main process. It exposes a
// tiny, fixed API; no Node.js or Electron objects reach the page.

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('securevaultDesktop', Object.freeze({
  isDesktop: true,
  platform: process.platform,
  /** Ask the app to wipe the clipboard after a delay if it still holds what was just copied. */
  scheduleClipboardClear: () => ipcRenderer.invoke('clipboard:schedule-clear'),
}));
