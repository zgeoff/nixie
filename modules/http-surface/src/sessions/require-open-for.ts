// oxlint-disable new-cap -- oRPC names a procedure's typed errors by their upper-case codes
import type { SessionPort } from '../types.ts';
import type { SignInErrors, SignedIn } from './require-signed-in.ts';

interface OpenRequest {
  readonly asking: SignedIn;

  // Null for what no locked browser may ask, whatever it may still run.
  readonly operation: string | null;
  readonly signedIn: SessionPort;
}

// Whoever asks, when it may run the operation as its lock stands. A reader's token has no lock.
export function requireOpenFor(request: OpenRequest, errors: SignInErrors): SignedIn {
  const asking = request.asking;
  const operation = request.operation;
  const lock = asking.kind === 'reader' ? 'open' : asking.session.lock;

  if (lock !== 'open' && (operation === null || !request.signedIn.canRunLocked(operation, lock))) {
    throw errors.SESSION_LOCKED();
  }

  return asking;
}
