import type { LogRecord } from '@heynixie/log/records';
import { readRecords } from '@heynixie/log/records';
import { modelMessageCodec } from '@heynixie/models';
import { taskStepStartedCodec } from '@heynixie/tasks/runner';
import { taskStepErroredCodec } from '@heynixie/tasks/task';
import { readImageTally } from '../inbox/read-image-tally';
import type { ImageTally } from '../types';
import { isPastImageBudget } from '../utils/is-past-image-budget';
import { buildLoopStepError } from './build-loop-step-error';
import { collectImageBlocks } from './collect-image-blocks';
import { collectTranscript } from './collect-transcript';
import { renderImageLimit } from './render-image-limit';
import { toBase64Length } from './to-base64-length';
import type { LoopStep } from './types';

// Images that pass the limit alone fit no request or summary, so the first step that meets such a
// record sends nothing. The step after it leaves that record's images out, so the thread goes on.
export async function requireImagesWithinLimit(loop: LoopStep): Promise<void> {
  const limit = loop.loop.images;

  const messages = await readOversizedMessages(loop);

  const transcript = collectUnreadTranscript(loop.records, limit);
  const oversized = [...messages, ...transcript];
  const oldest = Math.min(...oversized);

  if (!Number.isFinite(oldest)) {
    return;
  }

  const stepRecords = await readStepRecords(loop, oldest);

  const refused = pickRefusedThrough(stepRecords);

  if (oversized.some((record) => record > refused)) {
    throw buildLoopStepError(loop, 'images_over_limit', {
      isWaitingForOwner: true,
      isFinal: true,
      causeText: renderOverLimitCause(limit),
    });
  }
}

// The unread inbox records whose images alone pass the limit: your messages and the results of
// approved calls, sized before any image is read.
async function readOversizedMessages(loop: LoopStep): Promise<readonly number[]> {
  const run = loop.step.run;
  const replies = run.inStepActions?.replies;
  const oversized: number[] = [];

  for (const record of loop.step.input.inbox) {
    const tally = await readImageTally(run.context, record, replies?.get(record.sequence) ?? null);

    if (isPastImageBudget({ count: 0, bytes: 0 }, tally, loop.loop.images)) {
      oversized.push(record.sequence);
    }
  }

  return oversized;
}

// the transcript's records after its newest answer whose images alone pass the limit, from the sizes
// their image blocks hold
function collectUnreadTranscript(
  records: readonly LogRecord[],
  limit: ImageTally,
): readonly number[] {
  const transcript = collectTranscript(records);
  const answered = transcript.findLast((record) => record.kind === modelMessageCodec.kind);

  return transcript
    .filter((record) => answered === undefined || record.sequence > answered.sequence)
    .flatMap((record) => {
      const blocks = collectImageBlocks(record);

      const tally = {
        count: blocks.length,
        bytes: blocks.reduce((total, block) => total + toBase64Length(block.bytes), 0),
      };

      return isPastImageBudget({ count: 0, bytes: 0 }, tally, limit) ? [record.sequence] : [];
    });
}

const pageSize = 500;

// the step starts and step errors of the thread after a record
async function readStepRecords(loop: LoopStep, after: number): Promise<readonly LogRecord[]> {
  const read: LogRecord[] = [];

  for (;;) {
    const page = await readRecords(loop.step.run.context.log, {
      afterSequence: read.at(-1)?.sequence ?? after,
      thread: loop.step.input.taskID,
      kinds: ['task.step_started', 'task.step_errored'],
      order: 'oldest',
      limit: pageSize,
    });

    read.push(...page.map((entry) => entry.record));

    if (page.length < pageSize) {
      return read;
    }
  }
}

// A step reads its inbox and the transcript once it has started, so an images_over_limit step error
// refused each such record older than its step's start: the newest of those starts, or 0.
function pickRefusedThrough(records: readonly LogRecord[]): number {
  const starts = new Map(
    records.flatMap((record) =>
      record.kind === 'task.step_started'
        ? [[taskStepStartedCodec.decode(record.payload).stepKey, record.sequence] as const]
        : [],
    ),
  );

  return Math.max(
    0,
    ...records.flatMap((record) => {
      if (record.kind !== 'task.step_errored') {
        return [];
      }

      const payload = taskStepErroredCodec.decode(record.payload);
      const start = payload.stepKey === undefined ? undefined : starts.get(payload.stepKey);

      return payload.reason === 'images_over_limit' && start !== undefined ? [start] : [];
    }),
  );
}

function renderOverLimitCause(limit: ImageTally): string {
  return `A message or a tool's result holds more images than one request to this model carries, which is ${renderImageLimit(limit)}, so nixie sent nothing. Send fewer or smaller images.`;
}
