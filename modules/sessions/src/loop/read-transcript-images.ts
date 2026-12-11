import { readRecordAttachments } from '@heynixie/log/records';
import invariant from 'tiny-invariant';
import { collectImageBlocks } from './collect-image-blocks';
import { collectTranscript } from './collect-transcript';
import { pickImagesFrom } from './pick-images-from';
import type { ImageBlock, LoopStep } from './types';

// One image of a transcript record, with its bytes. `place` is its place among the record's images,
// across every message of the record, as an images record's marker names it.
export interface TranscriptImage {
  readonly place: number;
  readonly block: ImageBlock;
  readonly bytes: Uint8Array<ArrayBuffer>;
}

// A record of the newest transcript that holds images. `lost` is one whose bytes a forget took
// after the step read the record.
export type ImageRecord =
  | {
      readonly kind: 'readable';
      readonly record: number;
      readonly images: readonly TranscriptImage[];
    }
  | { readonly kind: 'lost'; readonly record: number };

// Each image of the newest transcript that an images record has not left out, by the record that
// holds it, in sequence order. A record holds its bytes as attachments in the order of its image
// blocks. Bytes that are missing or that no key opens stay so, so the step fails, never holds.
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
      return { kind: 'lost', record: holder.record };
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
      kind: 'readable',
      record: holder.record,
      images: holder.blocks.flatMap((block, place) => {
        const bytes = found.attachments[place];

        return bytes === undefined ? [] : [{ place, block, bytes }];
      }),
    };
  });
}
