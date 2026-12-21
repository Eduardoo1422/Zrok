/**
 * Typed license error contract shared by the license service and the HTTP layer.
 *
 * The iOS app (LicenseValidationService / ZrokKeyAuthView / ZrokPatchDownloadManager)
 * keys its behavior off the stable `code` field — never off human-readable messages.
 *
 * Contract (see RELATORIO_MISSAO_9.md for full examples):
 *   200 -> { status: "ACTIVE", ... }                    valid license
 *   400 -> INVALID_REQUEST                              malformed body (missing key/deviceIdentifier)
 *   401 -> LICENSE_INVALID                              unknown key / hash mismatch
 *   403 -> LICENSE_PAUSED | LICENSE_REVOKED |
 *          LICENSE_EXPIRED | LICENSE_INACTIVE           license state blocks access
 *   409 -> DEVICE_LIMIT_REACHED                         license valid, device cap hit
 *   429 -> RATE_LIMITED                                 too many attempts
 *   500 -> INTERNAL_ERROR                               unexpected server failure
 *
 * Rules enforced by this contract:
 *   - DEVICE_LIMIT_REACHED is never a revocation (client must keep the stored key).
 *   - 5xx / network failures are never a revocation (client must keep the stored key).
 *   - LICENSE_PAUSED preserves the session but blocks protected features.
 *   - LICENSE_REVOKED invalidates the session and requires a new key.
 */

export type LicenseErrorCode =
  | 'LICENSE_INVALID'
  | 'LICENSE_PAUSED'
  | 'LICENSE_REVOKED'
  | 'LICENSE_EXPIRED'
  | 'LICENSE_INACTIVE'
  | 'DEVICE_LIMIT_REACHED'
  | 'INVALID_REQUEST'
  | 'INTERNAL_ERROR';

export class LicenseError extends Error {
  readonly code: LicenseErrorCode;

  constructor(code: LicenseErrorCode, message: string) {
    super(message);
    this.name = 'LicenseError';
    this.code = code;
  }

  /** Stable HTTP status for each error code. */
  static httpStatus(code: LicenseErrorCode): number {
    switch (code) {
      case 'INVALID_REQUEST':
        return 400;
      case 'LICENSE_INVALID':
        return 401;
      case 'LICENSE_PAUSED':
      case 'LICENSE_REVOKED':
      case 'LICENSE_EXPIRED':
      case 'LICENSE_INACTIVE':
        return 403;
      case 'DEVICE_LIMIT_REACHED':
        return 409;
      case 'INTERNAL_ERROR':
        return 500;
    }
  }

  /** JSON body shape returned by the API (message is UI-facing, code is authoritative). */
  toJSON(): { error: string; code: LicenseErrorCode } {
    return { error: this.message, code: this.code };
  }
}
