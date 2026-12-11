import type { LogRecord } from '@heynixie/log/records';
import { readRecordAttachments } from '@heynixie/log/records';
import { modelMessageCodec } from '@heynixie/models';
import { ownerMessageCodec } from '@heynixie/tasks/inbox';
import type { ImageTally } from '../types';
import { isPastImageBudget } from '../utils/is-past-image-budget';
import { buildLoopStepError } from './build-loop-step-error';
import { collectImageBlocks } from './collect-image-blocks';
import { collectTranscript } from './collect-transcript';
import { toBase64Length } from './to-base64-length';
import type { LoopStep } from './types';

// Images that pass the limit alone fit no request or summary, so the step sends nothing. It checks
// the newest unread message from you, and each transcript record no model has read yet. An older
// message was refused already, so the input leaves its images out and a newer message goes on.
export async function requireImagesWithinLimit(loop: LoopStep): Promise<void> {
  const holders = [
    ...collectNewestMessage(loop.step.input.inbox),
    ...collectUnreadTranscript(loop.records),
  ];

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

interface ImageHolder {
  readonly record: number;
  readonly count: number;
}

function collectNewestMessage(inbox: readonly LogRecord[]): readonly ImageHolder[] {
  const newest = inbox.findLast((record) => record.kind === ownerMessageCodec.kind);
  const count = newest === undefined ? 0 : countMessageImages(newest);

  return newest === undefined || count === 0 ? [] : [{ record: newest.sequence, count }];
}

function countMessageImages(record: LogRecord): number {
  return ownerMessageCodec.tryDecodePartial(record.payload)?.images?.length ?? 0;
}

// the transcript's records after its newest answer that hold images
function collectUnreadTranscript(records: readonly LogRecord[]): readonly ImageHolder[] {
  const transcript = collectTranscript(records);
  const answered = transcript.findLast((record) => record.kind === modelMessageCodec.kind);

  return transcript
    .filter((record) => answered === undefined || record.sequence > answered.sequence)
    .flatMap((record) => {
      const count = collectImageBlocks(record).length;

      return count === 0 ? [] : [{ record: record.sequence, count }];
    });
}

function renderOverLimitCause(limit: ImageTally): string {
  const mebibytes = Math.floor(limit.bytes / (1024 * 1024));

  return `A message or a tool's result holds more images than one request to this model carries, which is ${String(limit.count)} images and ${String(mebibytes)} MiB of them, so nixie sent nothing. Send fewer or smaller images.`;
}
