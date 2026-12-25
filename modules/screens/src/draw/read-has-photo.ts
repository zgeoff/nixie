import type { ScreensRead } from '../types.ts';
import type { Revision } from '../widgets/read-revision.ts';

// Whether a file or a declared picture of the revision is marked as a photo.
export async function readHasPhoto(
  tx: ScreensRead,
  revision: Pick<Revision, 'body' | 'widgetID'>,
): Promise<boolean> {
  const marked = await tx.db
    .selectFrom('screens_widget_files')
    .select('file_id')
    .where('widget_id', '=', revision.widgetID)
    .where('is_photo', '=', 1)
    .execute();

  const photoIDs = new Set(marked.map((row) => row.file_id));

  return [...revision.body.files, ...revision.body.images].some((file) =>
    photoIDs.has(file.fileID),
  );
}
