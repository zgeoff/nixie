import { withWriteTransaction } from '@heynixie/log/records';
import type { PasskeyFailure } from '@heynixie/proposals';
import type { Assertion, ChallengeFor } from '../passkey/challenge-for';
import { checkPasskey } from '../passkey/check-passkey';
import type { APIContext, Identity } from '../types';
import { probeLiveIdentity } from '../utils/probe-live-identity';

export type AdminPasskeyRefusal =
  | { readonly status: 'unauthorized' }
  | { readonly status: 'no_passkey' }
  | { readonly status: 'passkey_required' }
  | { readonly status: 'passkey_failed'; readonly reason: PasskeyFailure };

interface AdminPasskeyRequest {
  readonly caller: Identity;
  readonly binding: ChallengeFor;
  readonly assertion: Assertion | undefined;
}

// The passkey check of a control on the admin page, run in a write transaction of its own before the
// change. A passed assertion opens the session's window once the transaction commits, as a risky
// approval's does. A refusal changes nothing, so a retry with a fresh assertion runs again.
export function checkAdminPasskey(
  context: APIContext,
  request: AdminPasskeyRequest,
): Promise<AdminPasskeyRefusal | null> {
  return withWriteTransaction(
    context.log.writer,
    async (tx): Promise<AdminPasskeyRefusal | null> => {
      if (!(await probeLiveIdentity(tx, context, request.caller.identityID))) {
        return { status: 'unauthorized' };
      }

      const outcome = await checkPasskey(context, tx, request);

      if (!('error' in outcome)) {
        return null;
      }

      if (outcome.error === 'NO_PASSKEY') {
        return { status: 'no_passkey' };
      }

      return outcome.error === 'PASSKEY_REQUIRED'
        ? { status: 'passkey_required' }
        : { status: 'passkey_failed', reason: outcome.reason };
    },
  );
}
