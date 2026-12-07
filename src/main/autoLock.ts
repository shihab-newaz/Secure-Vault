import type { LockReason } from '../shared/api';

export const IDLE_LOCK_SECONDS = 5 * 60;
const CHECK_INTERVAL_MS = 15_000;

export interface PowerMonitorLike {
  getSystemIdleTime(): number;
  on(event: 'lock-screen' | 'suspend', listener: () => void): unknown;
}

/**
 * Locks the Vault after five minutes without keyboard or mouse input anywhere on
 * the computer, and as soon as the screen locks or the computer goes to sleep.
 */
export function startAutoLock(
  power: PowerMonitorLike,
  lock: (reason: LockReason) => void,
  timers: { setInterval: typeof setInterval } = globalThis,
): ReturnType<typeof setInterval> {
  power.on('lock-screen', () => lock('screen-locked'));
  power.on('suspend', () => lock('suspend'));
  const timer = timers.setInterval(() => {
    if (power.getSystemIdleTime() >= IDLE_LOCK_SECONDS) lock('idle');
  }, CHECK_INTERVAL_MS);
  timer.unref?.();
  return timer;
}
