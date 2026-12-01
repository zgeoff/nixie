import type { WriteGuard } from '@heynixie/log/records';
import type { APIContext, Identity } from '../types';
import { probeLiveIdentity } from '../utils/probe-live-identity';

// The check that a change of the admin page runs in its own write transaction, after the passkey
// check committed: a device that is revoked between the two stops the change.
export function makeAdminGuard(context: APIContext, caller: Identity): WriteGuard {
  return (tx) => probeLiveIdentity(tx, context, caller.identityID);
}
