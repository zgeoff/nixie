import { buildFakeFileJSON } from './build-fake-file-json';
import { buildFakeModifiedTime } from './build-fake-modified-time';
import { canTrashFakeFile } from './can-trash-fake-file';
import { isReachable, listFakeFiles } from './list-fake-files';
import type { FakeDrive, FakeDriveCall, FakeDriveState, StoredFile } from './types';
import { uploadFakeFile } from './upload-fake-file';

// Routes one Drive request to the fake: the file list, a file's metadata, content and export, and
// the multipart uploads.
export function answerFakeDrive(
  drive: FakeDrive,
  state: FakeDriveState,
  call: FakeDriveCall,
): Promise<Response> | Response {
  const segments = call.url.pathname
    .split('/')
    .filter((segment) => segment !== '')
    .map((segment) => decodeURIComponent(segment));

  const isUpload = segments[0] === 'upload';
  const skipped = isUpload ? 3 : 2;
  const [kind, id, action] = segments.slice(skipped);

  if (kind !== 'files') {
    return notFound();
  }

  if (isUpload) {
    return uploadFakeFile(drive, state, { ...call, id });
  }

  if (id === undefined) {
    return listFakeFiles(drive, call.url);
  }

  if (
    id === 'root' &&
    call.request.method === 'GET' &&
    call.url.searchParams.get('fields') === 'id'
  ) {
    return Response.json({ id: 'my-drive-root' });
  }

  const stored = drive.files.get(id);

  if (stored === undefined || !isReachable(drive, stored)) {
    return notFound();
  }

  if (call.request.method === 'PATCH') {
    return trashFakeFile(call.request, stored, state);
  }

  if (action === 'export') {
    return new Response(stored.bytes, {
      headers: { 'content-type': call.url.searchParams.get('mimeType') ?? 'text/plain' },
    });
  }

  return call.url.searchParams.get('alt') === 'media'
    ? new Response(stored.bytes, { headers: { 'content-type': stored.mimeType } })
    : Response.json(buildFakeFileJSON(stored));
}

function notFound(): Response {
  return new Response('{"error":{"errors":[{"reason":"notFound"}]}}', { status: 404 });
}

async function trashFakeFile(
  request: Request,
  file: StoredFile,
  state: FakeDriveState,
): Promise<Response> {
  const body: unknown = await request.json();

  if (!canTrashFakeFile(body, file.canTrash)) {
    return new Response(null, { status: 400 });
  }

  file.isTrashed = true;
  file.modifiedTime = buildFakeModifiedTime(state);
  file.version = String(state.counter);

  return Response.json(buildFakeFileJSON(file));
}
