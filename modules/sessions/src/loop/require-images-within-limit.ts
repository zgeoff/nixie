import type { LogRecord } from '@heynixie/log/records';
import { readRecordAttachments } from '@heynixie/log/records';
import { ownerMessageCodec } from '@heynixie/tasks/inbox';
import type { ImageTally } from '../types';
import { isPastImageBudget } from '../utils/is-past-image-budget';
import { buildLoopStepError } from './build-loop-step-error';
import { collectImageBlocks } from './collect-image-blocks';
import { collectTranscript } from './collect-transcript';
import { toBase64Length } from './to-base64-length';
import type { LoopStep } from './types';

// Images that pass the limit alone fit no request, and no summary makes them fit, so the step sends
// nothing, a compaction included. It checks each inbox record of the turn, and the transcript's
// newest record that holds images, such as a tool's result.
export async function requireImagesWithinLimit(loop: LoopStep): Promise<void> {
  const inbox = loop.step.input.inbox.flatMap((record) => {
    const count = ownerMessageCodec.tryDecodePartial(record.payload)?.images?.length ?? 0;

    return count === 0 ? [] : [{ record: record.sequence, count }];
  });

  const newest = collectTranscript(loop.records).findLast(
    (record) => collectImageBlocks(record).length > 0,
  );

  const holders = [...inbox, ...(newest === undefined ? [] : [toHolder(newest)])];

  const attachments = await readRecordAttachments(
    loop.step.run.context.log,
    holders.map((holder) => holder.record),
  );

  const tallies = holders.map((holder): ImageTally => {
    const found = attachments.get(holder.record);
    const bytes = found?.status === 'readable' ? found.attachments.slice(0, holder.count) : [];

    return {
      count: bytes.length,
      bytes: bytes.reduce((total, image) => total + toBase64Length(image.length), 0),
    };
  });

  const limit = loop.loop.images;

  if (tallies.some((tally) => isPastImageBudget({ count: 0, bytes: 0 }, tally, limit))) {
    throw buildLoopStepError(loop, 'images_over_limit', {
      isWaitingForOwner: true,
      isFinal: true,
      causeText: renderOverLimitCause(limit),
    });
  }
}

function toHolder(record: LogRecord): { readonly record: number; readonly count: number } {
  return { record: record.sequence, count: collectImageBlocks(record).length };
}

function renderOverLimitCause(limit: ImageTally): string {
  const mebibytes = Math.floor(limit.bytes / (1024 * 1024));

  return `A message or a tool's result holds more images than one request to this model carries, which is ${String(limit.count)} images and ${String(mebibytes)} MiB of them, so nixie sent nothing. Send fewer or smaller images.`;
}
