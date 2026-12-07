import { probeTapWaiting, writeTapAnswer } from '@heynixie/actions';
import { withWriteTransaction } from '@heynixie/log/records';
import type { AnswerRefusal } from '@heynixie/proposals';
import { z } from 'zod';
import type { Assertion } from '../passkey/challenge-for';
import type { APIContext, Identity } from '../types';
import { buildInputHash } from '../utils/build-input-hash';
import { probeLiveIdentity } from '../utils/probe-live-identity';
import { readClientAction } from '../utils/read-client-action';
import { writeClientAction } from '../utils/write-client-action';
import { checkResumeTap } from './check-resume-tap';
import { withEntryMove } from './with-entry-move';

export interface LockedHoldAnswer {
  readonly actionID: string;
  readonly clientActionID: string;
  readonly passkey?: Assertion | undefined;
  readonly prf?: unknown;
  readonly entryKey?: unknown;
}

export type LockedHoldAnswerResult =
  | { readonly status: 'answered'; readonly actionID: string }
  | { readonly status: 'unauthorized' }
  | { readonly status: 'reused' }
  | { readonly status: 'not_allowed'; readonly reason: string }
  | { readonly status: 'passkey_refused'; readonly refusal: AnswerRefusal };

const procedure = 'approvals.answerLockedHold';
const storedSchema = z.object({ actionID: z.string() });

// Gives the tap that an approved action waits for, and releases it for its next attempt. A refusal
// stores nothing, so a retry with a fresh tap runs every check again.
export async function writeLockedHoldAnswer(
  context: APIContext,
  caller: Identity,
  answer: LockedHoldAnswer,
): Promise<LockedHoldAnswerResult> {
  const opened: { drop: (() => void) | null } = { drop: null };

  try {
    const request = {
      prf: answer.prf,
      readStored: () => readClientAction(context.log.writer.db, answer.clientActionID),
    };

    return await withEntryMove(context, request, (move) =>
      withWriteTransaction(context.log.writer, async (tx): Promise<LockedHoldAnswerResult> => {
        if (!(await probeLiveIdentity(tx, context, caller.identityID))) {
          return { status: 'unauthorized' };
        }

        const inputHash = buildInputHash({ actionID: answer.actionID });

        const earlier = await readClientAction(tx, answer.clientActionID);

        if (earlier !== null) {
          const isSame =
            earlier.procedure === procedure &&
            earlier.identityID === caller.identityID &&
            earlier.inputHash === inputHash;

          return isSame
            ? { status: 'answered', ...storedSchema.parse(earlier.result) }
            : { status: 'reused' };
        }

        if (!(await probeTapWaiting(tx, answer.actionID))) {
          return { status: 'not_allowed', reason: 'not_waiting' };
        }

        const tap = await checkResumeTap(context, tx, {
          caller,
          actionID: answer.actionID,
          assertion: answer.passkey,
          prf: answer.prf,
          entryKey: answer.entryKey,
        });

        if (tap.kind === 'refused') {
          return { status: 'passkey_refused', refusal: tap.refusal };
        }

        if (tap.kind === 'opened') {
          opened.drop = () => {
            tap.opened.check.drop(tap.opened.actionID);
          };
        }

        await writeTapAnswer(tx, context, answer.actionID);

        const result = { actionID: answer.actionID };

        await writeClientAction(tx, {
          clientActionID: answer.clientActionID,
          procedure,
          identityID: caller.identityID,
          inputHash,
          result,
          recordedAt: context.clock.now(),
        });

        // a refusal changes nothing in the vault, so the move comes after the last one
        if (tap.kind === 'opened') {
          await move(tx, tap.opened.actionID);
        }

        return { status: 'answered', ...result };
      }),
    );
  } catch (error) {
    opened.drop?.();
    throw error;
  }
}
