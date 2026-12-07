import { probeRetryRefused, readUnknownWaiting, writeUnknownAnswer } from '@heynixie/actions';
import type { UnknownChoice } from '@heynixie/actions';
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
import { checkRetryPasskey } from './check-retry-passkey';
import type { EntryMove } from './with-entry-move';
import { withEntryMove } from './with-entry-move';

export interface UnknownOutcomeAnswer {
  readonly actionID: string;
  readonly choice: UnknownChoice;
  readonly clientActionID: string;
  readonly passkey?: Assertion | undefined;
  readonly prf?: unknown;
  readonly entryKey?: unknown;
}

export type UnknownOutcomeAnswerResult =
  | { readonly status: 'answered'; readonly actionID: string; readonly choice: UnknownChoice }
  | { readonly status: 'unauthorized' }
  | { readonly status: 'reused' }
  | { readonly status: 'not_allowed'; readonly reason: string }
  | { readonly status: 'passkey_refused'; readonly refusal: AnswerRefusal };

// A checked action: the answer is stored under the client action ID, so a retry of the call gets
// the same result. A passkey refusal stores nothing, so a retry with a fresh assertion runs every
// check again.
export async function writeUnknownOutcomeAnswer(
  context: APIContext,
  caller: Identity,
  answer: UnknownOutcomeAnswer,
): Promise<UnknownOutcomeAnswerResult> {
  const opened: { drop: (() => void) | null } = { drop: null };

  try {
    const request = {
      prf: answer.prf,
      readStored: () => readClientAction(context.log.writer.db, answer.clientActionID),
    };

    return await withEntryMove(context, request, (move) =>
      runUnknownOutcomeAnswer(context, caller, { answer, opened, move }),
    );
  } catch (error) {
    opened.drop?.();
    throw error;
  }
}

interface UnknownOutcomeRun {
  readonly answer: UnknownOutcomeAnswer;
  readonly opened: { drop: (() => void) | null };
  readonly move: EntryMove;
}

const procedure = 'approvals.answerUnknownOutcome';

const storedSchema = z.object({
  actionID: z.string(),
  choice: z.enum(['happened', 'retry', 'drop', 'didnt_happen']),
});

function runUnknownOutcomeAnswer(
  context: APIContext,
  caller: Identity,
  run: UnknownOutcomeRun,
): Promise<UnknownOutcomeAnswerResult> {
  return withWriteTransaction(
    context.log.writer,
    async (tx): Promise<UnknownOutcomeAnswerResult> => {
      const answer = run.answer;
      const opened = run.opened;

      if (!(await probeLiveIdentity(tx, context, caller.identityID))) {
        return { status: 'unauthorized' };
      }

      const inputHash = buildInputHash({ actionID: answer.actionID, choice: answer.choice });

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

      const riskClass = await readUnknownWaiting(tx, answer.actionID);

      if (riskClass === null) {
        return { status: 'not_allowed', reason: 'not_waiting' };
      }

      // a retry of an attempt that may have reached its provider would send again, so it is refused
      const isRefused = await probeRetryRefused(context.log, tx, answer.actionID);

      if (answer.choice === 'retry' && isRefused) {
        return { status: 'not_allowed', reason: 'retry_refused' };
      }

      // a retry that reads a secret that only a fresh tap opens takes that tap, and not the retry's own
      const tap =
        answer.choice === 'retry'
          ? await checkResumeTap(context, tx, {
              caller,
              actionID: answer.actionID,
              assertion: answer.passkey,
              prf: answer.prf,
              entryKey: answer.entryKey,
            })
          : ({ kind: 'none' } as const);

      if (tap.kind === 'refused') {
        return { status: 'passkey_refused', refusal: tap.refusal };
      }

      if (tap.kind === 'opened') {
        opened.drop = () => {
          tap.opened.check.drop(tap.opened.actionID);
        };
      }

      const refusal =
        tap.kind === 'none'
          ? await checkRetryPasskey(context, tx, { caller, answer, riskClass })
          : null;

      if (refusal !== null) {
        return { status: 'passkey_refused', refusal };
      }

      await writeUnknownAnswer(tx, context, {
        actionID: answer.actionID,
        choice: answer.choice,
        identityID: caller.identityID,
      });

      const result = { actionID: answer.actionID, choice: answer.choice };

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
        await run.move(tx, tap.opened.actionID);
      }

      return { status: 'answered', ...result };
    },
  );
}
