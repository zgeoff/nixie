import { z } from 'zod';
import { APIS_ORIGIN } from '../../constants.ts';
import { buildFailure } from '../build-failure.ts';
import type { StandInAnswer, StandInRequest } from '../types.ts';
import { getFiles } from './get-files.ts';
import { listFiles } from './list-files.ts';
import { ROOT_FOLDER } from './root-folder.ts';
import { toFileJSON } from './to-file-json.ts';
import type { DriveState, StoredFile } from './types.ts';
import { uploadFile } from './upload-file.ts';

const FILES = `${APIS_ORIGIN}/drive/v3/files`;
const UPLOADS = `${APIS_ORIGIN}/upload/drive/v3/files`;

// The list, the facts, the content and the export of files, their multipart uploads, and the move to the
// trash.
export function answerDrive(state: DriveState, request: StandInRequest): StandInAnswer | null {
  const isUpload = request.address.startsWith(UPLOADS);

  if (!isUpload && !request.address.startsWith(FILES)) {
    return null;
  }

  const [id, action] = request.address
    .slice((isUpload ? UPLOADS : FILES).length + 1)
    .split('/')
    .filter((segment) => segment !== '')
    .map((segment) => decodeURIComponent(segment));

  const answer = (): Response => {
    if (isUpload) {
      return request.method === (id === undefined ? 'POST' : 'PATCH')
        ? uploadFile(state, request, id)
        : buildFailure(404, 'notFound');
    }

    return id === undefined ? listFiles(state, request) : answerFile(state, request, id, action);
  };

  return { permission: 'drive', answer };
}

function answerFile(
  state: DriveState,
  request: StandInRequest,
  id: string,
  action: string | undefined,
): Response {
  if (id === 'root') {
    return Response.json({ id: ROOT_FOLDER });
  }

  const file = getFiles(state, request.account ?? '').get(id);

  // Google hides a file in a shared drive from a request that doesn't say that it knows of them.
  if (
    file === undefined ||
    (file.driveID !== null && request.query.get('supportsAllDrives') !== 'true')
  ) {
    return buildFailure(404, 'notFound');
  }

  if (request.method === 'PATCH') {
    return moveFile(state, request, file);
  }

  if (action === 'export') {
    return new Response(new Uint8Array(file.bytes), {
      headers: { 'content-type': request.query.get('mimeType') ?? '' },
    });
  }

  return request.query.get('alt') === 'media'
    ? new Response(new Uint8Array(file.bytes), { headers: { 'content-type': file.mimeType } })
    : Response.json(toFileJSON(file, request.query.get('fields')));
}

const trashBody = z.strictObject({ trashed: z.boolean() });

function moveFile(state: DriveState, request: StandInRequest, file: StoredFile): Response {
  const body = trashBody.safeParse(JSON.parse(request.body));

  if (!body.success) {
    return buildFailure(400, 'badRequest');
  }

  if (!file.canTrash) {
    return buildFailure(403, 'insufficientFilePermissions');
  }

  Object.assign(file, state.makeChange(), { isTrashed: body.data.trashed });

  return Response.json(toFileJSON(file, request.query.get('fields')));
}
