import type { LogRecord } from '@heynixie/log/records';
import { readRecordAttachments } from '@heynixie/log/records';
import { modelMessageCodec } from '@heynixie/models';
import { ownerMessageCodec } from '@heynixie/tasks/inbox';
import type { ImageTally } from '../types';
import { isPastImageBudget } from '../utils/is-past-image-budget';
import { buildLoopStepError } from './build-loop-step-error';
import { collectImageBlocks } from './collect-image-blocks';
import { collectTranscript } from './collect-transcript';
import { renderImageLimit } from './render-image-limit';
import { toBase64Length } from './to-base64-length';
import type { LoopStep } from './types';

// Images that pass the limit alone fit no request or summary, so the step sends nothing. It checks
// the newest unread message from you, and each transcript record no model has read yet. An older
// message was refused already, so the input leaves its images out and a newer message goes on.
export async function requireImagesWithinLimit(loop: LoopStep): Promise<void> {
  const tallies = [
    ...(await readNewestMessageTally(loop)),
    ...collectUnreadTranscript(loop.records),
  ];

  const limit = loop.loop.images;

  if (tallies.some((tally) => isPastImageBudget({ count: 0, bytes: 0 }, tally, limit))) {
    throw buildLoopStepError(loop, 'images_over_limit', {
      isWaitingForOwner: true,
      isFinal: true,
      causeText: renderOverLimitCause(limit),
    });
  }
}

// A message from you names its images' media types, and its attachments hold their sizes.
async function readNewestMessageTally(loop: LoopStep): Promise<readonly ImageTally[]> {
  const newest = loop.step.input.inbox.findLast((record) => record.kind === ownerMessageCodec.kind);

  const count =
    newest === undefined
      ? 0
      : (ownerMessageCodec.tryDecodePartial(newest.payload)?.images?.length ?? 0);

  if (newest === undefined || count === 0) {
    return [];
  }

  const attachments = await readRecordAttachments(loop.step.run.context.log, [newest.sequence]);

  const found = attachments.get(newest.sequence);
  const bytes = found?.status === 'readable' ? found.attachments.slice(0, count) : [];

  return [
    {
      count: bytes.length,
      bytes: bytes.reduce((total, image) => total + toBase64Length(image.length), 0),
    },
  ];
}

// the transcript's records after its newest answer that hold images
function collectUnreadTranscript(records: readonly LogRecord[]): readonly ImageTally[] {
  const transcript = collectTranscript(records);
  const answered = transcript.findLast((record) => record.kind === modelMessageCodec.kind);

  return transcript
    .filter((record) => answered === undefined || record.sequence > answered.sequence)
    .flatMap((record) => {
      const blocks = collectImageBlocks(record);

      return blocks.length === 0
        ? []
        : [
            {
              count: blocks.length,
              bytes: blocks.reduce((total, block) => total + toBase64Length(block.bytes), 0),
            },
          ];
    });
}

function renderOverLimitCause(limit: ImageTally): string {
  return `A message or a tool's result holds more images than one request to this model carries, which is ${renderImageLimit(limit)}, so nixie sent nothing. Send fewer or smaller images.`;
}
