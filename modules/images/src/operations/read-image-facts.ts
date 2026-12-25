import type { ReadTx } from '@heynixie/kernel';
import { z } from 'zod';
import { toImageID } from '../state/to-image-id.ts';
import type { ImageRow, ImagesScope } from '../types.ts';
import type { ImageFacts } from './constants.ts';

const promptPayload = z.object({ prompt: z.string() });
const namePayload = z.object({ name: z.string().nullable() });

// The facts of each picture. It opens the event that made each, so the result goes when any of them is
// forgotten.
export async function readImageFacts(
  tx: Pick<ReadTx<ImagesScope>, 'readPayloads'>,
  rows: readonly ImageRow[],
): Promise<readonly ImageFacts[]> {
  const payloads = await tx.readPayloads(
    rows.flatMap((row) => [
      row.event_id,
      ...(row.name_event_id === null ? [] : [row.name_event_id]),
    ]),
  );

  // A damaged record has no words to show.
  const open = (eventID: string | null): unknown => {
    const opened = eventID === null ? undefined : payloads.get(eventID);

    return opened?.kind === 'present' ? opened.payload : null;
  };

  return rows.map((row) => {
    const made = promptPayload.safeParse(open(row.event_id));
    const named = namePayload.safeParse(open(row.name_event_id));

    return {
      imageID: toImageID(row.image_id),
      fileID: row.is_forgotten === 1 ? null : row.file_id,
      fromImageID: row.from_image_id === null ? null : toImageID(row.from_image_id),
      origin: pickOrigin(row),
      size: row.size,
      name: named.success ? named.data.name : null,
      prompt: made.success ? made.data.prompt : null,
      isPinned: row.is_pinned === 1,
      isForgotten: row.is_forgotten === 1,
      madeAtMs: row.made_at_ms,
    };
  });
}

function pickOrigin(row: ImageRow): ImageFacts['origin'] {
  if (row.origin === 'drawn') {
    return 'drawn';
  }

  return row.has_photo === 1 ? 'photo' : 'file';
}
