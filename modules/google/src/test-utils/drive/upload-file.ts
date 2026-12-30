import { buildFailure } from '../build-failure.ts';
import type { StandInRequest } from '../types.ts';
import { getFiles } from './get-files.ts';
import { parseUpload } from './parse-upload.ts';
import { ROOT_FOLDER } from './root-folder.ts';
import { toFileJSON } from './to-file-json.ts';
import type { DriveState, StoredFile } from './types.ts';

const MOST_PROPERTY_BYTES = 124;

// A multipart upload: with no ID it makes a private file at the top of My Drive, and with one it replaces
// the content of that file and merges its name and properties.
export function uploadFile(
  state: DriveState,
  request: StandInRequest,
  id: string | undefined,
): Response {
  const upload = parseUpload(request.headers.get('content-type') ?? '', request.body);
  const files = getFiles(state, request.account ?? '');
  const stored = id === undefined ? undefined : files.get(id);

  if (
    id !== undefined &&
    (stored === undefined ||
      (stored.driveID !== null && request.query.get('supportsAllDrives') !== 'true'))
  ) {
    return buildFailure(404, 'notFound');
  }

  const properties = Object.entries(upload?.metadata.appProperties ?? {});

  if (
    upload === null ||
    request.query.get('uploadType') !== 'multipart' ||
    properties.some(([key, value]) => Buffer.byteLength(key + value) > MOST_PROPERTY_BYTES)
  ) {
    return buildFailure(400, 'badRequest');
  }

  const change = state.makeChange();
  const metadata = upload.metadata;

  const file: StoredFile = {
    ...(stored ?? {
      id: `made-${change.version}`,
      name: 'Untitled',
      mimeType: upload.mimeType,
      parent: ROOT_FOLDER,
      driveID: null,
      isOwned: true,
      isShared: false,
      isTrashed: false,
      canTrash: true,
    }),
    ...change,
    ...(metadata.name === undefined ? {} : { name: metadata.name }),
    ...(metadata.mimeType === undefined ? {} : { mimeType: metadata.mimeType }),
    bytes: new TextEncoder().encode(upload.text),
    appProperties: { ...stored?.appProperties, ...metadata.appProperties },
  };

  files.set(file.id, file);

  return Response.json(toFileJSON(file, request.query.get('fields')));
}
