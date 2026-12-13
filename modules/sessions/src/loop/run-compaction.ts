import { renderCompactionInstruction } from '@heynixie/compaction';
import {
  buildModelRecord,
  modelCompactionFailedCodec,
  modelInputAddedCodec,
  removeTranscriptKeys,
  serializeInput,
} from '@heynixie/models';
import { mintBlockID } from '@heynixie/wire/text';
import { formatMessageTime } from '../message/format-message-time';
import { readSessionMarks } from '../utils/read-session-marks';
import { buildCompactionInput } from './build-compaction-input';
import { buildFailedRequestError } from './build-failed-request-error';
import { buildLoopStepError } from './build-loop-step-error';
import type { MessageAnswer } from './build-message-record';
import { buildTranscriptInput } from './build-transcript-input';
import type { OpeningDefinitions } from './build-transcript-opened';
import { collectTurnRecords } from './collect-turn-records';
import { hashText } from './hash-text';
import { isImageUpdate } from './is-image-update';
import { pickSummaryText } from './pick-summary-text';
import { runModelRequest } from './run-model-request';
import type { LoopStep } from './types';
import { waitAtLoopPoint } from './wait-at-loop-point';
import { writeCompactionRecords } from './write-compaction-records';
import { writeRequestEnd } from './write-request-end';
import { writeStepRecords } from './write-step-records';
import { writeUnansweredEnd } from './write-unanswered-end';

export interface CompactionPlan {
  readonly trigger: 'threshold' | 'overflow';

  // the context of the transcript's newest answer, or null when it has none
  readonly contextSize: number | null;

  // the system prompt and the tool list that the new opening holds
  readonly sent: OpeningDefinitions;
}

// `stopped`: an interrupt aborted the request, or another step ended it. `failed` holds the error
// that a step compacting for an overflow throws.
export type CompactionEnd =
  | { readonly kind: 'summarized' }
  | { readonly kind: 'stopped' }
  | { readonly kind: 'overflowed' }
  | { readonly kind: 'failed'; readonly error: Error };

// Sends one compaction request on the transcript. A summary opens a new transcript, and the keys of
// the records before it go. A request that fails, or whose answer is no summary, writes
// model.compaction_failed, unless it overflowed or an interrupt stopped it.
export async function runCompaction(loop: LoopStep, plan: CompactionPlan): Promise<CompactionEnd> {
  const turn = collectTurnRecords(loop.records);

  const last = turn.findLast(
    (record) =>
      (record.kind === 'model.input_added' && !isImageUpdate(record)) ||
      record.kind === 'model.message',
  );

  const transcript =
    last?.kind === 'model.input_added' && modelInputAddedCodec.decode(last.payload).isClock
      ? buildTranscriptInput({
          ...loop,
          records: loop.records.filter((record) => record.sequence !== last.sequence),
        }).input
      : buildTranscriptInput(loop).input;

  const run = loop.step.run;

  const now = new Date(run.context.clock.now());

  const input = buildCompactionInput(transcript, {
    trigger: plan.trigger,
    instruction: renderCompactionInstruction({
      at: formatMessageTime(now, null, { defaultZone: run.defaultZone, now }),
      summaryTokens: run.compaction.summaryTokens,
      ownerName: run.memorySettings.ownerName,
      prompts: loop.step.definitions.prompts,
    }),
    mint: mintBlockID,
  });

  if (NIXIE_TEST_BUILD) {
    await waitAtLoopPoint(loop, 'loop.compaction.before');
  }

  const sent = await runModelRequest(loop, {
    purpose: 'compaction',
    input,
    inputHash: hashText(serializeInput(input)),

    // the compaction's input holds a line of text in place of each image
    images: [],
  });

  const end = sent.end;

  if (end.kind === 'answer') {
    return runCompactionAnswer(loop, plan, { request: sent.request, frame: end.frame });
  }

  await writeUnansweredEnd(loop, sent, end);

  if (end.kind === 'aborted') {
    return { kind: 'stopped' };
  }

  if (end.kind === 'failed' && end.frame.error === 'overflow') {
    await writeCompactionFailed(loop, plan, 'the compaction request overflowed the context window');

    return { kind: 'overflowed' };
  }

  await writeCompactionFailed(loop, plan, `the compaction request failed: ${pickEndError(end)}`);

  return {
    kind: 'failed',
    error:
      end.kind === 'failed'
        ? buildFailedRequestError(loop, end.frame, 0)
        : buildLoopStepError(loop, 'guest', { isWaitingForOwner: false }),
  };
}

async function runCompactionAnswer(
  loop: LoopStep,
  plan: CompactionPlan,
  reply: MessageAnswer,
): Promise<CompactionEnd> {
  if (NIXIE_TEST_BUILD) {
    await waitAtLoopPoint(loop, 'loop.compaction.arrived');
  }

  const summary = pickSummaryText(reply.frame);

  // An answer that is no summary never joins a transcript, so its request ends with its usage.
  if (summary === null) {
    await writeRequestEnd(loop, reply.request, {
      outcome: 'failed',
      error: 'unknown',
      ...(reply.frame.usage === undefined ? {} : { usage: reply.frame.usage }),
      detail: 'the compaction answer held no summary',
    });

    await writeCompactionFailed(loop, plan, 'the compaction answer held no summary');

    return {
      kind: 'failed',
      error: buildLoopStepError(loop, 'compaction_failed', { isWaitingForOwner: false }),
    };
  }

  const opening = await writeCompactionRecords(loop, {
    ...reply,
    summary,
    trigger: plan.trigger,
    contextSize: plan.contextSize,
    sent: plan.sent,
  });

  if (opening === null) {
    return { kind: 'stopped' };
  }

  if (NIXIE_TEST_BUILD) {
    await waitAtLoopPoint(loop, 'loop.compaction.stored');
  }

  await removeTranscriptKeys(loop.step.run.context.log, loop.step.input.taskID, opening);

  if (NIXIE_TEST_BUILD) {
    await waitAtLoopPoint(loop, 'loop.compaction.keys_removed');
  }

  return { kind: 'summarized' };
}

// The failure count starts again after each summary and each rebuild notice, and the step may have
// written a notice since it read its marks, so the count is read again here.
async function writeCompactionFailed(
  loop: LoopStep,
  plan: CompactionPlan,
  message: string,
): Promise<void> {
  const run = loop.step.run;

  const marks = await readSessionMarks(run.context, loop.step.input.taskID, run.sinceSequence);

  await writeStepRecords(loop, [
    buildModelRecord(
      { definitions: run.context.definitions, model: run.model },
      modelCompactionFailedCodec,
      {
        payload: {
          trigger: plan.trigger,
          failures: marks.compactionFailures + 1,
          ...(plan.contextSize === null ? {} : { contextSize: plan.contextSize }),
        },
        message,
      },
    ),
  ]);
}

function pickEndError(end: Parameters<typeof writeUnansweredEnd>[2]): string {
  return end.kind === 'failed' ? end.frame.error : 'guest';
}
