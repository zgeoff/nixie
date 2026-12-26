import { FILE_SUBJECT_TYPE } from '@heynixie/files';
import type { SubjectRef } from '@heynixie/kernel';
import { WIDGET_TYPE } from '../constants.ts';
import { readOriginals } from '../pictures/read-originals.ts';
import type { OriginalParts } from '../pictures/read-originals.ts';
import type { ScreensRead } from '../types.ts';
import type { Revision } from '../widgets/read-revision.ts';

// What a picture of the widget shows: the widget, and what each of its files was copied from. A
// forget doesn't go on from a copy to what was made with it, so the picture names them all. It leaves
// out what is forgotten already, because the widget draws none of that.
export async function readWidgetCopies(
  tx: ScreensRead,
  parts: OriginalParts,
  revision: Pick<Revision, 'body' | 'widgetID'>,
): Promise<readonly SubjectRef[]> {
  const originalIDs = [...revision.body.files, ...revision.body.images]
    .map((file) => file.originalID)
    .filter((originalID) => originalID !== null);

  const copies: SubjectRef[] = [{ type: WIDGET_TYPE, id: revision.widgetID }];

  for (const id of new Set(originalIDs)) {
    const isForgotten = await tx.readIsErased({ type: FILE_SUBJECT_TYPE, id });

    if (!isForgotten) {
      const originals = await readOriginals(tx, parts, id);

      copies.push(...originals);
    }
  }

  return copies;
}
