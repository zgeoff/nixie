import type { WriteTransaction } from '@heynixie/log/records';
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

// What the caller's own check refused, once the assertion and its binding had passed
export interface AdminOwnRefusal<Refusal> {
  readonly status: 'refused';
  readonly refusal: Refusal;
}

interface AdminPasskeyRequest {
  readonly caller: Identity;
  readonly binding: ChallengeFor;
  readonly assertion: Assertion | undefined;
}

interface AdminCheckedRequest<Refusal> extends AdminPasskeyRequest {
  // What the control checks beside a passed assertion, in the same transaction, such as the key that
  // opens a locked entry. It runs only for an assertion, and its refusal leaves the passkey as it was.
  readonly after: (tx: WriteTransaction) => Promise<Refusal | null>;
}

// The passkey check of a control on the admin page, run in a write transaction of its own before the
// change. A passed assertion opens the session's window once the transaction commits, as a risky
// approval's does. A refusal changes nothing, so a retry with a fresh assertion runs again.
export function checkAdminPasskey<Refusal>(
  context: APIContext,
  request: AdminCheckedRequest<Refusal>,
): Promise<AdminPasskeyRefusal | AdminOwnRefusal<Refusal> | null>;

export function checkAdminPasskey(
  context: APIContext,
  request: AdminPasskeyRequest,
): Promise<AdminPasskeyRefusal | null>;

export function checkAdminPasskey<Refusal>(
  context: APIContext,
  request: AdminPasskeyRequest & Partial<AdminCheckedRequest<Refusal>>,
): Promise<AdminPasskeyRefusal | AdminOwnRefusal<Refusal> | null> {
  return withWriteTransaction(
    context.log.writer,
    async (tx): Promise<AdminPasskeyRefusal | AdminOwnRefusal<Refusal> | null> => {
      if (!(await probeLiveIdentity(tx, context, request.caller.identityID))) {
        return { status: 'unauthorized' };
      }

      const after = request.after;

      const outcome = await checkPasskey<AdminOwnRefusal<Refusal>>(context, tx, {
        caller: request.caller,
        binding: request.binding,
        assertion: request.assertion,
        ...(after === undefined
          ? {}
          : {
              after: async () => {
                const refusal = await after(tx);

                return refusal === null ? null : { status: 'refused', refusal };
              },
            }),
      });

      if ('status' in outcome) {
        return outcome;
      }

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
