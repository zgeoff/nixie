// oxlint-disable new-cap -- oRPC names a procedure's typed errors by their upper-case codes
import type { KeyRefusal } from '../lock/read-key-refusal';

interface KeyRefusalErrors {
  readonly NO_PRF: () => Error;
  readonly PRF_MISMATCH: () => Error;
  readonly NO_COPY: () => Error;
  readonly KEY_MISMATCH: () => Error;
}

// Ends the procedure with the typed error for what the call brought to open a locked entry's key.
export function throwKeyRefusal(refusal: KeyRefusal, errors: KeyRefusalErrors): never {
  if (refusal === 'no_prf') {
    throw errors.NO_PRF();
  }

  if (refusal === 'prf_mismatch') {
    throw errors.PRF_MISMATCH();
  }

  if (refusal === 'key_mismatch') {
    throw errors.KEY_MISMATCH();
  }

  throw errors.NO_COPY();
}
