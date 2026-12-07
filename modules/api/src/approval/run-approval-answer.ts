import type { ContractInputs } from '@heynixie/contract';
import type {
  AnswerOutcome,
  AnswerRefusal,
  AnswerSettlement,
  PasskeyGate,
  ProposalCoreDeps,
  ProposalRefusal,
} from '@heynixie/proposals';
import { answerProposal } from '@heynixie/proposals';
import { waitAtFaultPoint } from '@heynixie/tasks/runner';
import type { Transaction } from 'kysely';
import { match } from 'ts-pattern';
import { z } from 'zod';
import type { APIContext, Identity } from '../types';
import { buildInputHash } from '../utils/build-input-hash';
import { probeLiveIdentity } from '../utils/probe-live-identity';
import { readClientAction } from '../utils/read-client-action';
import { writeClientAction } from '../utils/write-client-action';
import { buildHashedInput } from './build-hashed-input';
import { SettledError } from './settled-error';
import { storedApprovalSchema } from './stored-approval-schema';

export type ApprovalAnswer = ContractInputs['approvals']['answerProposal'];

export type ApprovalRun =
  | { readonly status: 'settled'; readonly settlement: AnswerSettlement }
  | { readonly status: 'unauthorized' }
  | { readonly status: 'passkey_refused'; readonly refusal: AnswerRefusal }
  | { readonly status: 'reused' };

export interface ApprovalAnswerRequest {
  readonly answer: ApprovalAnswer;
  readonly passkey: PasskeyGate | undefined;

  // runs in the transaction that commits an approval, once the approval is stored
  readonly onApproved?: (tx: Transaction<unknown>) => Promise<void>;
}

// A checked action: the refusal of an answer is stored under the client action ID, so a retry gets
// the same refusal. A passkey refusal is the exception: nothing is stored, so a retry with a fresh
// assertion runs every check again.
export async function runApprovalAnswer(
  context: APIContext,
  deps: ProposalCoreDeps,
  caller: Identity,
  request: ApprovalAnswerRequest,
): Promise<ApprovalRun> {
  const run = await runCheckedAnswer(context, deps, caller, request);

  writeRefusalLog(context, request.answer.proposalID, run);

  return run;
}

const procedure = 'approvals.answerProposal';

async function runCheckedAnswer(
  context: APIContext,
  deps: ProposalCoreDeps,
  caller: Identity,
  request: ApprovalAnswerRequest,
): Promise<ApprovalRun> {
  const answer = request.answer;
  const inputHash = buildInputHash(buildHashedInput(answer));
  const query = { context, caller, answer, inputHash };

  const earlier = await readSettled(context.log.writer.db, query);

  if (earlier !== null) {
    return earlier;
  }

  try {
    const outcome = await answerProposal(deps, buildAnswerInput(answer, caller), {
      ...(request.passkey === undefined ? {} : { passkey: request.passkey }),
      probeCaller: (tx) => probeLiveIdentity(tx, context, caller.identityID),
      writeSettlement: async (tx, settlement) => {
        const settled = await readSettled(tx, query);

        if (settled !== null) {
          throw new SettledError(settled);
        }

        await writeClientAction(tx, {
          clientActionID: answer.clientActionID,
          procedure,
          identityID: caller.identityID,
          inputHash,
          result: z.record(z.string(), z.json()).parse(settlement),
          recordedAt: context.clock.now(),
        });

        // every refusal of the answer lies before this point, and a refusal is stored here too
        if (settlement.status === 'answered' && settlement.result.state === 'approved') {
          await request.onApproved?.(tx);
        }

        if (
          NIXIE_TEST_BUILD &&
          settlement.status === 'answered' &&
          settlement.result.state === 'approved'
        ) {
          await waitAtFaultPoint('consume.commit.before', {
            kind: 'proposal',
            id: answer.proposalID,
          });
        }
      },
    });

    if (NIXIE_TEST_BUILD && outcome.status === 'answered' && outcome.result.state === 'deferred') {
      await waitAtFaultPoint('defer.commit.after', { kind: 'proposal', id: answer.proposalID });
    }

    return toRun(outcome);
  } catch (error) {
    // an overlapping call with the same ID may have committed first
    if (error instanceof SettledError) {
      return error.settlement;
    }

    const committed = await readSettled(context.log.writer.db, query);

    if (committed === null) {
      throw error;
    }

    return committed;
  }
}

interface AnswerQuery {
  readonly context: APIContext;
  readonly caller: Identity;
  readonly answer: ApprovalAnswer;
  readonly inputHash: string;
}

async function readSettled(
  db: Parameters<typeof readClientAction>[0],
  query: AnswerQuery,
): Promise<ApprovalRun | null> {
  const earlier = await readClientAction(db, query.answer.clientActionID);

  if (earlier === null) {
    return null;
  }

  const isSame =
    earlier.procedure === procedure &&
    earlier.identityID === query.caller.identityID &&
    earlier.inputHash === query.inputHash;

  return isSame
    ? { status: 'settled', settlement: storedApprovalSchema.parse(earlier.result) }
    : { status: 'reused' };
}

function buildAnswerInput(answer: ApprovalAnswer, caller: Identity) {
  return {
    proposalID: answer.proposalID,
    actionHash: answer.actionHash,
    choice: answer.choice,
    ...(answer.ruleHash === undefined ? {} : { ruleHash: answer.ruleHash }),
    ...(answer.trust === undefined ? {} : { trust: answer.trust }),
    ...(answer.placeHash === undefined ? {} : { placeHash: answer.placeHash }),
    ...(answer.tickedPlaces === undefined ? {} : { tickedPlaces: answer.tickedPlaces }),
    ...(answer.deferUntil === undefined ? {} : { deferUntil: answer.deferUntil.getTime() }),
    ...(answer.note === undefined ? {} : { note: answer.note }),
    ...(answer.memory === undefined ? {} : { memory: answer.memory }),
    ...(answer.mail === undefined ? {} : { mail: answer.mail }),
    identityID: caller.identityID,
    channel: 'browser' as const,
  };
}

function toRun(outcome: AnswerOutcome): ApprovalRun {
  if (outcome.status === 'unauthorized' || outcome.status === 'passkey_refused') {
    return outcome;
  }

  return { status: 'settled', settlement: outcome };
}

// One line when nixie refuses an answer, whatever the path, so a card that says nothing leaves a
// reason in the log.
function writeRefusalLog(context: APIContext, proposalID: string, run: ApprovalRun): void {
  const reason = match(run)
    .with({ status: 'settled', settlement: { status: 'refused' } }, (refused) =>
      pickRefusalReason(refused.settlement.refusal),
    )
    .with({ status: 'settled' }, () => null)
    .with({ status: 'unauthorized' }, () => 'unauthorized')
    .with({ status: 'passkey_refused' }, (refused) => refused.refusal.error.toLowerCase())
    .with({ status: 'reused' }, () => 'client_action_id_reused')
    .exhaustive();

  if (reason === null) {
    return;
  }

  context.logger?.('approvals.answer_refused', { proposalID, reason }, 'warn');
}

function pickRefusalReason(refusal: ProposalRefusal): string {
  if (refusal.error === 'NOT_ALLOWED') {
    return refusal.reason;
  }

  return refusal.error === 'CLOSED' ? `closed_${refusal.state}` : refusal.error.toLowerCase();
}
