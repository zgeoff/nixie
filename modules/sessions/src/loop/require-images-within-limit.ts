import type { LogRecord } from '@heynixie/log/records';
import { readRecordAttachments, readRecords } from '@heynixie/log/records';
import { modelMessageCodec } from '@heynixie/models';
import { ownerMessageCodec } from '@heynixie/tasks/inbox';
import { taskStepStartedCodec } from '@heynixie/tasks/runner';
import { taskStepErroredCodec } from '@heynixie/tasks/task';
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
  const messages = collectMessageHolders(loop.step.input.inbox);
  const transcript = collectUnreadTranscript(loop.records, limit);
  const oldest = Math.min(...[...messages, ...transcript].map((holder) => holder.record));

  if (!Number.isFinite(oldest)) {
    return;
  }

  const stepRecords = await readStepRecords(loop, oldest);

  const refused = pickRefusedThrough(stepRecords);
  const unrefused = messages.filter((holder) => holder.record > refused);

  const oversized = await readOversizedMessages(loop, unrefused);

  if (oversized || transcript.some((holder) => holder.record > refused)) {
    throw buildLoopStepError(loop, 'images_over_limit', {
      isWaitingForOwner: true,
      isFinal: true,
      causeText: renderOverLimitCause(limit),
    });
  }
}

interface ImageHolder {
  readonly record: number;
  readonly count: number;
}

// every unread message from you that holds images
function collectMessageHolders(inbox: readonly LogRecord[]): readonly ImageHolder[] {
  return inbox.flatMap((record) => {
    const count =
      record.kind === ownerMessageCodec.kind
        ? (ownerMessageCodec.tryDecodePartial(record.payload)?.images?.length ?? 0)
        : 0;

    return count === 0 ? [] : [{ record: record.sequence, count }];
  });
}

// the transcript's records after its newest answer whose images alone pass the limit, from the sizes
// their image blocks hold
function collectUnreadTranscript(
  records: readonly LogRecord[],
  limit: ImageTally,
): readonly ImageHolder[] {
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

      return isPastImageBudget({ count: 0, bytes: 0 }, tally, limit)
        ? [{ record: record.sequence, count: blocks.length }]
        : [];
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

// A message from you names its images' media types, and its attachments hold their sizes.
async function readOversizedMessages(
  loop: LoopStep,
  holders: readonly ImageHolder[],
): Promise<boolean> {
  if (holders.length === 0) {
    return false;
  }

  const attachments = await readRecordAttachments(
    loop.step.run.context.log,
    holders.map((holder) => holder.record),
  );

  return holders.some((holder) => {
    const found = attachments.get(holder.record);
    const bytes = found?.status === 'readable' ? found.attachments.slice(0, holder.count) : [];

    const tally = {
      count: bytes.length,
      bytes: bytes.reduce((total, image) => total + toBase64Length(image.length), 0),
    };

    return isPastImageBudget({ count: 0, bytes: 0 }, tally, loop.loop.images);
  });
}

function renderOverLimitCause(limit: ImageTally): string {
  return `A message or a tool's result holds more images than one request to this model carries, which is ${renderImageLimit(limit)}, so nixie sent nothing. Send fewer or smaller images.`;
}
