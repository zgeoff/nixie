import type { AnswerRefusal, FreshTapCheck, FreshTapRead, PasskeyGate } from '@heynixie/proposals';
import type { APIContext, Identity } from '../types';
import type { Assertion } from './challenge-for';
import { checkPasskey } from './check-passkey';

interface AnswerGateRequest {
  readonly caller: Identity;
  readonly assertion: Assertion | undefined;

  // what the answer carries beside the assertion, which only a feature reads; never stored
  readonly prf?: unknown;
  readonly entryKey?: unknown;
}

// What a passed tap opened for an action, so the caller can drop it when the answer does not commit
export interface OpenedTap {
  readonly check: FreshTapCheck;
  readonly actionID: string;
}

export type AnswerGate = Extract<PasskeyGate, { readonly kind: 'device' }> & {
  readonly readOpened: () => OpenedTap | null;
};

// The gate of a device answer. A refusal names what is missing: no live passkey, no assertion, or an
// assertion that failed. A row that needs a fresh tap binds the assertion to its proposal and hash
// under a check that no window covers, and asks its feature to open what the tap carries.
export function createPasskeyAnswerGate(
  context: APIContext,
  request: AnswerGateRequest,
): AnswerGate {
  const state: { opened: OpenedTap | null } = { opened: null };

  return {
    kind: 'device',
    readOpened: () => state.opened,
    check: async (tx, _row, answer, tap) => {
      if (tap !== null) {
        return checkFreshTap(context, tx, {
          request,
          tap,
          answer,
          onOpened: (opened) => {
            state.opened = opened;
          },
        });
      }

      const outcome = await checkPasskey(context, tx, {
        caller: request.caller,
        assertion: request.assertion,
        binding: {
          kind: 'answer',
          proposalID: answer.proposalID,
          actionHash: answer.actionHash ?? '',
          choice: answer.choice,
          ...(answer.ruleHash === undefined ? {} : { ruleHash: answer.ruleHash }),
          ...(answer.markKnown === undefined ? {} : { markKnown: answer.markKnown }),
          ...(answer.placeHash === undefined ? {} : { placeHash: answer.placeHash }),
          ...(answer.tickedPlaces === undefined ? {} : { tickedPlaces: [...answer.tickedPlaces] }),
        },
      });

      return 'error' in outcome ? outcome : null;
    },
  };
}

type GateCheck = Parameters<Extract<PasskeyGate, { kind: 'device' }>['check']>;

interface FreshTapRequest {
  readonly request: AnswerGateRequest;
  readonly tap: FreshTapRead;
  readonly answer: GateCheck[2];
  readonly onOpened: (opened: OpenedTap) => void;
}

const refusals = {
  no_prf: { error: 'NO_PRF' },
  prf_mismatch: { error: 'PRF_MISMATCH' },
  no_copy: { error: 'NO_COPY' },
  key_mismatch: { error: 'KEY_MISMATCH' },
  changed: { error: 'ENTRY_CHANGED' },
} as const satisfies Record<string, AnswerRefusal>;

async function checkFreshTap(
  context: APIContext,
  tx: GateCheck[0],
  fresh: FreshTapRequest,
): Promise<AnswerRefusal | null> {
  const answer = fresh.answer;

  // the binding names the proposal and its hash alone, so an answer that asks for more is not covered
  if (answer.choice !== 'approve' || answer.markKnown !== undefined) {
    return { error: 'PASSKEY_FAILED', reason: 'binding' };
  }

  const assertion = fresh.request.assertion;

  // The feature opens what the tap carries once the assertion and its binding passed, and before
  // the check records the passkey's use, so a refused key leaves the passkey as it was.
  const outcome = await checkPasskey<AnswerRefusal>(context, tx, {
    caller: fresh.request.caller,
    assertion,
    binding: {
      kind: 'locked_answer',
      op: 'answer',
      proposalID: answer.proposalID,
      actionHash: answer.actionHash ?? '',
    },
    ...(assertion === undefined
      ? {}
      : {
          after: async () => {
            const refusal = await fresh.tap.check.open(tx, {
              target: fresh.tap.target,
              credentialID: assertion.id,
              prf: fresh.request.prf,
              entryKey: fresh.request.entryKey,
            });

            return refusal === null ? null : refusals[refusal];
          },
        }),
  });

  if ('error' in outcome) {
    return outcome;
  }

  // a verified assertion is present; the type alone leaves it optional
  if (assertion === undefined) {
    return refusals.no_prf;
  }

  fresh.onOpened({ check: fresh.tap.check, actionID: fresh.tap.target.actionID });

  return null;
}
