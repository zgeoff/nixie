import { createHash } from 'node:crypto';
import { readRecordAttachments } from '@heynixie/log/records';
import type { ImageRef } from '@heynixie/models';
import invariant from 'tiny-invariant';
import { collectImageBlocks } from './collect-image-blocks';
import { collectTranscript } from './collect-transcript';
import { StepCutError } from './step-cut-error';
import type { LoopStep } from './types';

// One image of a transcript record, with its bytes. `place` is its place among the record's images,
// across every message of the record, as an images record's marker names it.
interface TranscriptImage {
  readonly place: number;
  readonly bytes: Uint8Array<ArrayBuffer>;
}

// A record of the newest transcript whose images the request carries.
export interface ImageRecord {
  readonly record: number;
  readonly images: readonly TranscriptImage[];
}

// The images of each record that the input sends an image of, each checked against the size and
// digest its block holds. A forget that took a record's bytes after the step read the record cuts
// the step, as the gate does for a write. Bytes that are missing or that no key opens stay so.
export async function readTranscriptImages(
  loop: LoopStep,
  refs: readonly ImageRef[],
): Promise<readonly ImageRecord[]> {
  const transcript = collectTranscript(loop.records);

  const named = new Set(refs.map((ref) => ref.record));

  const holders = transcript.filter((record) => named.has(record.sequence));

  const attachments = await readRecordAttachments(
    loop.step.run.context.log,
    holders.map((holder) => holder.sequence),
  );

  return holders.map((holder): ImageRecord => {
    const record = holder.sequence;
    const found = attachments.get(record);

    if (found?.status === 'shredded') {
      throw new StepCutError();
    }

    if (found?.status !== 'readable') {
      throw new Error(
        `the images of record ${record} are ${found?.status ?? 'missing'}, so no request can carry them`,
      );
    }

    const blocks = collectImageBlocks(holder);

    invariant(
      found.attachments.length === blocks.length,
      `record ${record} holds ${found.attachments.length} attachments for ${blocks.length} images`,
    );

    return {
      record,
      images: blocks.map((block, place) => {
        const bytes = found.attachments[place];

        if (
          bytes === undefined ||
          bytes.length !== block.bytes ||
          createHash('sha256').update(bytes).digest('hex') !== block.sha256
        ) {
          throw new Error(`the image at place ${place} of record ${record} differs from its block`);
        }

        return { place, bytes };
      }),
    };
  });
}
