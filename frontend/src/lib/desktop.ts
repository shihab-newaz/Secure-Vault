// Bridge exposed by the Electron preload script (desktop/src/preload.js).
// In the browser build it is undefined and every helper here is a no-op.

interface SecureVaultDesktopBridge {
  readonly isDesktop: true;
  readonly platform: string;
  scheduleClipboardClear: () => Promise<boolean>;
}

declare global {
  interface Window {
    securevaultDesktop?: SecureVaultDesktopBridge;
  }
}

export const isDesktop = (): boolean => typeof window !== 'undefined' && !!window.securevaultDesktop?.isDesktop;

/**
 * In the desktop app, wipe the clipboard after a short delay if it still holds
 * the secret that was just copied. Failures are ignored: clearing is best effort.
 */
export function scheduleClipboardClear(): void {
  window.securevaultDesktop?.scheduleClipboardClear().catch(() => undefined);
}
