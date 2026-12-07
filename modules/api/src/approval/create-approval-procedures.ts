// oxlint-disable new-cap -- oRPC names a procedure's typed errors by their upper-case codes
import { readImageEntry } from '@heynixie/connectors/image';
import type { AnswerSettlement } from '@heynixie/proposals';
import { writeProposalSeen } from '@heynixie/proposals';
import { requireCaller } from '../memory/require-caller';
import { createPasskeyAnswerGate } from '../passkey/create-passkey-answer-gate';
import { buildProposalCoreDeps } from '../proposal/build-proposal-core-deps';
import type { ProposalParts } from '../proposal/build-proposal-core-deps';
import { readScreenPicture } from '../proposal/read-screen-picture';
import type { APIContext } from '../types';
import { apiImplementer } from '../utils/api-implementer';
import { readClientAction } from '../utils/read-client-action';
import { dropUnapprovedTap } from './drop-unapproved-tap';
import { readApprovalItems } from './read-approval-items';
import { readApprovalProposals } from './read-approval-proposals';
import type { ApprovalAnswer, ApprovalRun } from './run-approval-answer';
import { runApprovalAnswer } from './run-approval-answer';
import { throwAnswerRefusal } from './throw-answer-refusal';
import { withEntryMove } from './with-entry-move';
import { writeLockedHoldAnswer } from './write-locked-hold-answer';
import { writeUnknownOutcomeAnswer } from './write-unknown-outcome-answer';

export function createApprovalProcedures(context: APIContext, parts: ProposalParts) {
  const approvals = apiImplementer.approvals;
  const deps = buildProposalCoreDeps(context, parts);

  return {
    listItems: approvals.listItems.handler(async (options) => {
      await requireCaller(context, options.context.sessionToken, options.errors.UNAUTHORIZED);

      return readApprovalItems(context, deps, parts.readMemory);
    }),

    readProposals: approvals.readProposals.handler(async (options) => {
      const caller = await requireCaller(
        context,
        options.context.sessionToken,
        options.errors.UNAUTHORIZED,
      );

      return readApprovalProposals(context, deps, parts.readMemory, {
        caller,
        proposalIDs: options.input.proposalIDs,
      });
    }),

    readImage: approvals.readImage.handler(async (options) => {
      await requireCaller(context, options.context.sessionToken, options.errors.UNAUTHORIZED);

      const screen = await readScreenPicture(context.log, options.input.imageID);

      if (screen !== null) {
        return new File([screen.bytes], `screen-${options.input.imageID}`, {
          type: screen.mediaType,
        });
      }

      const image = await readImageEntry(context.log, options.input.imageID);

      if (image.kind !== 'ok') {
        throw options.errors.IMAGE_NOT_FOUND();
      }

      return new File([image.bytes], `image-${image.row.image_id}`, {
        type: image.row.media_type,
      });
    }),

    markSeen: approvals.markSeen.handler(async (options) => {
      await requireCaller(context, options.context.sessionToken, options.errors.UNAUTHORIZED);

      const seen = await writeProposalSeen(deps, options.input.proposalID);

      return { isFirst: seen === 'recorded' };
    }),

    answerProposal: approvals.answerProposal.handler(async (options) => {
      const caller = await requireCaller(
        context,
        options.context.sessionToken,
        options.errors.UNAUTHORIZED,
      );

      const gate = createPasskeyAnswerGate(context, {
        caller,
        assertion: options.input.passkey,
        prf: options.input.prf,
        entryKey: options.input.entryKey,
      });

      const request = {
        prf: options.input.prf,
        readStored: () => readClientAction(context.log.writer.db, options.input.clientActionID),
      };

      const run = await withEntryMove(context, request, (move) =>
        runApprovalAnswer(context, deps, caller, {
          answer: options.input,
          passkey: gate,
          onApproved: async (tx) => {
            const opened = gate.readOpened();

            if (opened !== null) {
              await move(tx, opened.actionID);
            }
          },
        }),
      ).catch((error: unknown) => {
        dropUnapprovedTap(gate, null);
        throw error;
      });

      dropUnapprovedTap(gate, run);

      if (run.status === 'unauthorized') {
        throw options.errors.UNAUTHORIZED();
      }

      if (run.status === 'passkey_refused') {
        throwAnswerRefusal(run.refusal, options.errors);
      }

      if (run.status === 'reused') {
        throw options.errors.CLIENT_ACTION_ID_REUSED();
      }

      const settlement = run.settlement;

      if (settlement.status === 'answered') {
        return settlement.result;
      }

      const refusal = settlement.refusal;

      if (refusal.error === 'CONFLICT') {
        throw options.errors.CONFLICT({ data: { current: refusal.current } });
      }

      if (refusal.error === 'CLOSED') {
        throw options.errors.CLOSED({ data: { state: refusal.state } });
      }

      throw options.errors.NOT_ALLOWED({
        data: { reason: refusal.error === 'NOT_FOUND' ? 'not_found' : refusal.reason },
      });
    }),

    answerUnknownOutcome: approvals.answerUnknownOutcome.handler(async (options) => {
      const caller = await requireCaller(
        context,
        options.context.sessionToken,
        options.errors.UNAUTHORIZED,
      );

      const result = await writeUnknownOutcomeAnswer(context, caller, options.input);

      if (result.status === 'answered') {
        return { actionID: result.actionID, choice: result.choice };
      }

      if (result.status === 'passkey_refused') {
        throwAnswerRefusal(result.refusal, options.errors);
      }

      if (result.status === 'not_allowed') {
        throw options.errors.NOT_ALLOWED({ data: { reason: result.reason } });
      }

      throw {
        reused: options.errors.CLIENT_ACTION_ID_REUSED,
        unauthorized: options.errors.UNAUTHORIZED,
      }[result.status]();
    }),

    answerLockedHold: approvals.answerLockedHold.handler(async (options) => {
      const caller = await requireCaller(
        context,
        options.context.sessionToken,
        options.errors.UNAUTHORIZED,
      );

      const result = await writeLockedHoldAnswer(context, caller, options.input);

      if (result.status === 'answered') {
        return { actionID: result.actionID };
      }

      if (result.status === 'passkey_refused') {
        throwAnswerRefusal(result.refusal, options.errors);
      }

      if (result.status === 'not_allowed') {
        throw options.errors.NOT_ALLOWED({ data: { reason: result.reason } });
      }

      throw {
        reused: options.errors.CLIENT_ACTION_ID_REUSED,
        unauthorized: options.errors.UNAUTHORIZED,
      }[result.status]();
    }),

    answerProposals: approvals.answerProposals.handler(async (options) => {
      const caller = await requireCaller(
        context,
        options.context.sessionToken,
        options.errors.UNAUTHORIZED,
      );

      const results = [];

      for (const answer of options.input.answers) {
        const run = await runApprovalAnswer(context, deps, caller, {
          answer,
          passkey: createPasskeyAnswerGate(context, { caller, assertion: undefined }),
        });

        if (run.status === 'unauthorized') {
          throw options.errors.UNAUTHORIZED();
        }

        const result = toRunResult(answer, run);

        results.push(result);
      }

      return { results };
    }),
  };
}

function toRunResult(
  answer: ApprovalAnswer,
  run: Exclude<ApprovalRun, { status: 'unauthorized' }>,
) {
  if (run.status === 'reused') {
    return {
      proposalID: answer.proposalID,
      error: 'NOT_ALLOWED' as const,
      reason: 'client_action_id_reused',
    };
  }

  // a batch carries no assertion, so every passkey refusal asks for a tap
  if (run.status === 'passkey_refused') {
    return { proposalID: answer.proposalID, error: 'PASSKEY_REQUIRED' as const };
  }

  return toBatchResult(answer, run.settlement);
}

function toBatchResult(answer: ApprovalAnswer, settlement: AnswerSettlement) {
  if (settlement.status === 'answered') {
    return settlement.result;
  }

  const refusal = settlement.refusal;

  if (refusal.error === 'CONFLICT') {
    return { proposalID: answer.proposalID, error: 'CONFLICT' as const, current: refusal.current };
  }

  if (refusal.error === 'CLOSED') {
    return { proposalID: answer.proposalID, error: 'CLOSED' as const, state: refusal.state };
  }

  return {
    proposalID: answer.proposalID,
    error: 'NOT_ALLOWED' as const,
    reason: refusal.error === 'NOT_FOUND' ? 'not_found' : refusal.reason,
  };
}
