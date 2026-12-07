import { VAULT_METHODS, type ErrorCode, type Result, type SecureVaultBridge, type VaultApi, type VaultMethod } from '../../shared/api';

declare global {
  interface Window {
    securevault: SecureVaultBridge;
  }
}

export class ApiError extends Error {
  constructor(
    readonly code: ErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

type ValueOf<P> = P extends Promise<Result<infer T>> ? T : never;
type Client = { [K in VaultMethod]: (...args: Parameters<VaultApi[K]>) => Promise<ValueOf<ReturnType<VaultApi[K]>>> };

/** The Vault API with each Result unwrapped: failures throw an ApiError. */
export const api = Object.fromEntries(
  VAULT_METHODS.map((method) => [
    method,
    async (...args: unknown[]) => {
      const call = window.securevault[method] as (...a: unknown[]) => Promise<Result<unknown>>;
      const result = await call(...args);
      if (result.ok) return result.value;
      throw new ApiError(result.error.code, result.error.message);
    },
  ]),
) as Client;

export function onLocked(listener: Parameters<SecureVaultBridge['onLocked']>[0]): () => void {
  return window.securevault.onLocked(listener);
}

export function errorMessage(err: unknown): string {
  return err instanceof ApiError ? err.message : 'Something went wrong. Try again.';
}

export const shortcut = (key: string) => `${window.securevault.platform === 'darwin' ? '⌘' : 'Ctrl+'}${key}`;
