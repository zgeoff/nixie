import { renderCompactionInstruction } from '@heynixie/compaction';
import type { RecordInput } from '@heynixie/log/records';
import {
  buildModelRecord,
  modelCompactionFailedCodec,
  modelInputAddedCodec,
  removeTranscriptKeys,
  serializeInput,
} from '@heynixie/models';
import { formatMessageTime } from '../message/format-message-time';
import { readSessionMarks } from '../utils/read-session-marks';
import { buildCompactionInput } from './build-compaction-input';
import type { MessageAnswer } from './build-message-record';
import { buildTranscriptInput } from './build-transcript-input';
import { collectImageBytes } from './collect-image-bytes';
import { collectTurnRecords } from './collect-turn-records';
import { hashText } from './hash-text';
import { isImageUpdate } from './is-image-update';
import { pickFrameOverflow } from './pick-frame-overflow';
import { pickSummaryText } from './pick-summary-text';
import { readTranscriptImages } from './read-transcript-images';
import { runModelRequest } from './run-model-request';
import { toFrameInput } from './to-frame-input';
import type { LoopStep } from './types';
import { waitAtLoopPoint } from './wait-at-loop-point';
import { writeCompactionRecords } from './write-compaction-records';
import { writeRequestEnd } from './write-request-end';
import { writeStepRecords } from './write-step-records';
import { writeUnansweredEnd } from './write-unanswered-end';

export interface CompactionPlan {
  // the context of the transcript's newest answer, or null when it has none
  readonly contextSize: number | null;
}

// `stopped`: an interrupt aborted the request, or another step ended it.
export type CompactionEnd =
  | { readonly kind: 'summarized' }
  | { readonly kind: 'stopped' }
  | { readonly kind: 'failed' };

// Sends one compaction request: the transcript as the turn sends it, with the instruction after it.
// A summary opens a new transcript and removes the old keys. A request that fails, or whose answer
// is no summary, writes model.compaction_failed, and the turn goes on with the transcript it has.
export async function runCompaction(loop: LoopStep, plan: CompactionPlan): Promise<CompactionEnd> {
  const turn = collectTurnRecords(loop.records);

  const last = turn.findLast(
    (record) =>
      (record.kind === 'model.input_added' && !isImageUpdate(record)) ||
      record.kind === 'model.message',
  );

  const built =
    last?.kind === 'model.input_added' && modelInputAddedCodec.decode(last.payload).isClock
      ? buildTranscriptInput({
          ...loop,
          records: loop.records.filter((record) => record.sequence !== last.sequence),
        })
      : buildTranscriptInput(loop);

  const run = loop.step.run;

  const now = new Date(run.context.clock.now());

  const input = buildCompactionInput(
    built.input,
    renderCompactionInstruction({
      at: formatMessageTime(now, null, { defaultZone: run.defaultZone, now }),
      summaryTokens: run.compaction.summaryTokens,
      recentTokens: run.compaction.recentTokens,
      ownerName: run.memorySettings.ownerName,
      prompts: loop.step.definitions.prompts,
    }),
  );

  const images = await readTranscriptImages(loop, built.images);

  const sentImages = collectImageBytes(images, built.images);

  // The instruction can push a transcript that fits the turn's frame past the guest's limit. That
  // fails the compaction, and the turn goes on with the transcript it has.
  const over = pickFrameOverflow(loop, {
    profile: run.turnProfile,
    input: toFrameInput(input, sentImages),
  });

  if (over !== null) {
    await writeCompactionFailed(
      loop,
      plan,
      `the compaction request holds ${String(over.frameBytes)} bytes, more than the ${String(over.limitBytes)} bytes the guest reads in one frame`,
    );

    return { kind: 'failed' };
  }

  if (NIXIE_TEST_BUILD) {
    await waitAtLoopPoint(loop, 'loop.compaction.before');
  }

  const sent = await runModelRequest(loop, {
    purpose: 'compaction',
    input,
    inputHash: hashText(serializeInput(input)),
    images: sentImages,
  });

  const end = sent.end;

  if (end.kind === 'answer') {
    return runCompactionAnswer(loop, plan, { request: sent.request, frame: end.frame });
  }

  // The end and its failure go in one transaction, so a step that a kill cut after the end still
  // writes the failure notice.
  if (end.kind === 'aborted') {
    await writeUnansweredEnd(loop, sent, end);

    return { kind: 'stopped' };
  }

  const failure = await readCompactionFailed(
    loop,
    plan,
    `the compaction request failed: ${pickEndError(end)}`,
  );

  await writeUnansweredEnd(loop, sent, end, [failure]);

  return { kind: 'failed' };
}

async function writeCompactionFailed(
  loop: LoopStep,
  plan: CompactionPlan,
  message: string,
): Promise<void> {
  await writeStepRecords(loop, [await readCompactionFailed(loop, plan, message)]);
}

// The failure count starts again after each summary and each rebuild notice, and the step may have
// written a notice since it read its marks, so the count is read again here.
async function readCompactionFailed(
  loop: LoopStep,
  plan: CompactionPlan,
  message: string,
): Promise<RecordInput> {
  const run = loop.step.run;

  const marks = await readSessionMarks(run.context, loop.step.input.taskID, run.sinceSequence);

  return buildModelRecord(
    { definitions: run.context.definitions, model: run.model },
    modelCompactionFailedCodec,
    {
      payload: {
        trigger: 'threshold',
        failures: marks.compactionFailures + 1,
        ...(plan.contextSize === null ? {} : { contextSize: plan.contextSize }),
      },
      message,
    },
  );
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
    const failure = await readCompactionFailed(loop, plan, 'the compaction answer held no summary');

    await writeRequestEnd(
      loop,
      reply.request,
      {
        outcome: 'failed',
        error: 'unknown',
        ...(reply.frame.usage === undefined ? {} : { usage: reply.frame.usage }),
        detail: 'the compaction answer held no summary',
      },
      [failure],
    );

    return { kind: 'failed' };
  }

  const opening = await writeCompactionRecords(loop, {
    ...reply,
    summary,
    contextSize: plan.contextSize,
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

function pickEndError(end: Parameters<typeof writeUnansweredEnd>[2]): string {
  return end.kind === 'failed' ? end.frame.error : 'guest';
}
