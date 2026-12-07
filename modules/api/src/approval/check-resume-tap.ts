import type { AnswerRefusal } from '@heynixie/proposals';
import { readActionFreshTap } from '@heynixie/proposals';
import type { Transaction } from 'kysely';
import type { Assertion } from '../passkey/challenge-for';
import { checkPasskey } from '../passkey/check-passkey';
import type { OpenedTap } from '../passkey/create-passkey-answer-gate';
import type { APIContext, Identity } from '../types';

interface ResumeRequest {
  readonly caller: Identity;
  readonly actionID: string;
  readonly assertion: Assertion | undefined;

  // what the answer carries beside the assertion, which only a feature reads; never stored
  readonly prf: unknown;
  readonly entryKey: unknown;
}

export type ResumeTap =
  | { readonly kind: 'none' }
  | { readonly kind: 'refused'; readonly refusal: AnswerRefusal }
  | { readonly kind: 'opened'; readonly opened: OpenedTap };

const refusals = {
  no_prf: { error: 'NO_PRF' },
  prf_mismatch: { error: 'PRF_MISMATCH' },
  no_copy: { error: 'NO_COPY' },
  key_mismatch: { error: 'KEY_MISMATCH' },
  changed: { error: 'ENTRY_CHANGED' },
} as const satisfies Record<string, AnswerRefusal>;

// The tap that releases an action which reads a secret that only a fresh tap opens: the assertion
// is bound to the action, no window covers it, and its feature opens what the tap carries for the
// action's next attempt. `none` for an action that needs no tap.
export async function checkResumeTap(
  context: APIContext,
  tx: Transaction<unknown>,
  request: ResumeRequest,
): Promise<ResumeTap> {
  const tap = await readActionFreshTap(tx, request.actionID);

  if (tap === null) {
    return { kind: 'none' };
  }

  const assertion = request.assertion;

  // The feature opens what the tap carries once the assertion and its binding passed, and before
  // the check records the passkey's use, so a refused key leaves the passkey as it was.
  const outcome = await checkPasskey<AnswerRefusal>(context, tx, {
    caller: request.caller,
    assertion,
    binding: { kind: 'locked_answer', op: 'resume', actionID: request.actionID },
    ...(assertion === undefined
      ? {}
      : {
          after: async () => {
            const refusal = await tap.check.open(tx, {
              target: tap.target,
              credentialID: assertion.id,
              prf: request.prf,
              entryKey: request.entryKey,
            });

            return refusal === null ? null : refusals[refusal];
          },
        }),
  });

  if ('error' in outcome) {
    return { kind: 'refused', refusal: outcome };
  }

  // a verified assertion is present; the type alone leaves it optional
  if (assertion === undefined) {
    return { kind: 'refused', refusal: refusals.no_prf };
  }

  return { kind: 'opened', opened: { check: tap.check, actionID: tap.target.actionID } };
}
