import { renderFileMarkers } from '../../pictures/render-file-markers.ts';
import { toBlockID } from '../render/to-block-id.ts';
import type { LoopRecord } from '../state/types.ts';
import type { Opened } from '../turn/types.ts';
import { pickStoredFiles } from './pick-stored-files.ts';
import type { StoredFile } from './pick-stored-files.ts';

export interface RecordPicture {
  readonly fileID: string;
  readonly mediaType: string;

  // Its size in base64, which is how a request carries it.
  readonly bytes: number;

  // The line that names it, beside the picture or in its place.
  readonly marker: string;
}

// The types that every model API reads. A picture of another type keeps only its marker.
const MODEL_PICTURE_TYPES: ReadonlySet<string> = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
]);

// The pictures of one message or result, in order.
export function collectPictures(
  record: LoopRecord,
  opened: Opened | undefined,
): readonly RecordPicture[] {
  const files = pickStoredFiles(opened, 'files');
  const markers = renderFileMarkers(files, toBlockID(record.eventID));
  const dropped = files.map((file, index) => toRecordPicture(file, markers[index] ?? ''));

  const shown = pickStoredFiles(opened, 'pictures').map((file, index) => {
    const id = `${toBlockID(record.eventID)}-t${String(index + 1)}`;

    return toRecordPicture(file, `<tool-image id="${id}"/>`);
  });

  return [...dropped, ...shown].filter((picture) => MODEL_PICTURE_TYPES.has(picture.mediaType));
}

function toRecordPicture(file: StoredFile, marker: string): RecordPicture {
  return {
    fileID: file.id,
    mediaType: file.mediaType,
    bytes: Math.ceil(file.bytes / 3) * 4,
    marker,
  };
}
