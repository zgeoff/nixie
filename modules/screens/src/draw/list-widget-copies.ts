import { FILE_SUBJECT_TYPE } from '@heynixie/files';
import type { SubjectRef } from '@heynixie/kernel';
import { WIDGET_TYPE } from '../constants.ts';
import type { Revision } from '../widgets/read-revision.ts';

// What a picture of the widget shows: the widget, and each file that one of its own was copied from. A
// forget doesn't go on from a copy to what was made with it, so the picture names them all.
export function listWidgetCopies(
  revision: Pick<Revision, 'body' | 'widgetID'>,
): readonly SubjectRef[] {
  const originalIDs = [...revision.body.files, ...revision.body.images]
    .map((file) => file.originalID)
    .filter((originalID) => originalID !== null);

  return [
    { type: WIDGET_TYPE, id: revision.widgetID },
    ...[...new Set(originalIDs)].map((id) => ({ type: FILE_SUBJECT_TYPE, id })),
  ];
}
