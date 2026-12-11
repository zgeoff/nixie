import { readRecordAttachments } from '@heynixie/log/records';
import invariant from 'tiny-invariant';
import { collectImageBlocks } from './collect-image-blocks';
import { collectTranscript } from './collect-transcript';
import { pickImagesFrom } from './pick-images-from';
import { StepCutError } from './step-cut-error';
import type { ImageBlock, LoopStep } from './types';

// One image of a transcript record, with its bytes. `place` is its place among the record's images,
// across every message of the record, as an images record's marker names it.
export interface TranscriptImage {
  readonly place: number;
  readonly block: ImageBlock;
  readonly bytes: Uint8Array<ArrayBuffer>;
}

// A record of the newest transcript whose images the request carries.
export interface ImageRecord {
  readonly record: number;
  readonly images: readonly TranscriptImage[];
}

// Each image of the newest transcript that an images record has not left out, in sequence order.
// A forget that took a record's bytes after the step read the record cuts the step, as the gate
// does for a write. Bytes that are missing or that no key opens stay so, so the step fails.
export async function readTranscriptImages(loop: LoopStep): Promise<readonly ImageRecord[]> {
  const transcript = collectTranscript(loop.records);
  const from = pickImagesFrom(transcript);

  const holders = transcript.flatMap((record) => {
    const blocks = collectImageBlocks(record);

    return blocks.length === 0 || record.sequence < from
      ? []
      : [{ record: record.sequence, blocks }];
  });

  const attachments = await readRecordAttachments(
    loop.step.run.context.log,
    holders.map((holder) => holder.record),
  );

  return holders.map((holder): ImageRecord => {
    const found = attachments.get(holder.record);

    if (found?.status === 'shredded') {
      throw new StepCutError();
    }

    if (found?.status !== 'readable') {
      throw new Error(
        `the images of record ${holder.record} are ${found?.status ?? 'missing'}, so no request can carry them`,
      );
    }

    invariant(
      found.attachments.length === holder.blocks.length,
      `record ${holder.record} holds ${found.attachments.length} attachments for ${holder.blocks.length} images`,
    );

    return {
      record: holder.record,
      images: holder.blocks.flatMap((block, place) => {
        const bytes = found.attachments[place];

        return bytes === undefined ? [] : [{ place, block, bytes }];
      }),
    };
  });
}
