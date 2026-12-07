import type { ErrorCode } from '../../shared/api';

/** An error the UI can show as-is. Anything else becomes INTERNAL with a generic message. */
export class VaultError extends Error {
  constructor(
    readonly code: ErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'VaultError';
  }
}
