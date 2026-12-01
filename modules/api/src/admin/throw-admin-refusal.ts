// oxlint-disable new-cap -- oRPC names a procedure's typed errors by their upper-case codes
import type { AdminPasskeyRefusal } from './check-admin-passkey';

interface PasskeyFailedOptions {
  readonly data: {
    readonly reason: Extract<AdminPasskeyRefusal, { status: 'passkey_failed' }>['reason'];
  };
}

interface AdminRefusalErrors {
  readonly UNAUTHORIZED: () => Error;
  readonly NO_PASSKEY: () => Error;
  readonly PASSKEY_REQUIRED: () => Error;
  readonly PASSKEY_FAILED: (options: PasskeyFailedOptions) => Error;
}

// Ends the procedure with the typed error that the refusal names.
export function throwAdminRefusal(refusal: AdminPasskeyRefusal, errors: AdminRefusalErrors): never {
  if (refusal.status === 'unauthorized') {
    throw errors.UNAUTHORIZED();
  }

  if (refusal.status === 'no_passkey') {
    throw errors.NO_PASSKEY();
  }

  if (refusal.status === 'passkey_required') {
    throw errors.PASSKEY_REQUIRED();
  }

  throw errors.PASSKEY_FAILED({ data: { reason: refusal.reason } });
}
