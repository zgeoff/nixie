// oxlint-disable new-cap -- oRPC names a procedure's typed errors by their upper-case codes
import type { AnswerRefusal, PasskeyFailure } from '@heynixie/proposals';

interface FailedData {
  readonly data: { readonly reason: PasskeyFailure };
}

interface NotAllowedData {
  readonly data: { readonly reason: string };
}

interface AnswerRefusalErrors {
  readonly PASSKEY_REQUIRED: () => Error;
  readonly NO_PASSKEY: () => Error;
  readonly NO_PRF: () => Error;
  readonly PRF_MISMATCH: () => Error;
  readonly NO_COPY: () => Error;
  readonly KEY_MISMATCH: () => Error;
  readonly PASSKEY_FAILED: (options: FailedData) => Error;
  readonly NOT_ALLOWED: (options: NotAllowedData) => Error;
}

// Ends the procedure with the typed error of a passkey refusal. Nothing is stored for it, so a retry
// with a fresh tap runs every check again.
export function throwAnswerRefusal(refusal: AnswerRefusal, errors: AnswerRefusalErrors): never {
  if (refusal.error === 'PASSKEY_FAILED') {
    throw errors.PASSKEY_FAILED({ data: { reason: refusal.reason } });
  }

  if (refusal.error === 'ENTRY_CHANGED') {
    throw errors.NOT_ALLOWED({ data: { reason: 'entry_changed' } });
  }

  throw {
    PASSKEY_REQUIRED: errors.PASSKEY_REQUIRED,
    NO_PASSKEY: errors.NO_PASSKEY,
    NO_PRF: errors.NO_PRF,
    PRF_MISMATCH: errors.PRF_MISMATCH,
    NO_COPY: errors.NO_COPY,
    KEY_MISMATCH: errors.KEY_MISMATCH,
  }[refusal.error]();
}
