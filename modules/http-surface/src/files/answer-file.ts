import { z } from 'zod';
import type { FilesPort, OpenCapability, OperationCapability, SignIn } from '../types.ts';
import { pickServedType } from './pick-served-type.ts';

export const FILES_PATH = '/rpc/files/';

// Files in and out, each decided by an ordinary operation of the session's own capability, so the
// rules and the record hold here too. Only the bytes go round the action.
export function answerFile(
  web: FilesPort | null,
  openCapability: OpenCapability,
  signIn: SignIn,
  request: Request,
): Promise<Response> {
  const url = new URL(request.url);

  const fileID = url.pathname.slice(FILES_PATH.length);

  if (signIn.kind !== 'signed-in') {
    const status = signIn.kind === 'signed-out' ? 401 : 503;

    return Promise.resolve(new Response(null, { status }));
  }

  if (web === null) {
    return Promise.resolve(new Response('not found', { status: 404 }));
  }

  const capability = openCapability({ kind: 'session', sessionID: signIn.session.sessionID });

  if (request.method === 'POST' && fileID === '') {
    return answerUpload(web, capability, request, url);
  }

  if (request.method === 'GET' && fileID !== '') {
    return url.searchParams.get('size') === 'thumbnail'
      ? answerDownload(capability, fileID, web.readThumbnail)
      : answerDownload(capability, fileID, web.readOpened);
  }

  return Promise.resolve(new Response('not found', { status: 404 }));
}

const uploaded = z.object({ file: z.string() });

async function answerUpload(
  web: FilesPort,
  capability: OperationCapability,
  request: Request,
  url: URL,
): Promise<Response> {
  const length = Number(request.headers.get('content-length') ?? '');

  if (!Number.isSafeInteger(length) || length < 1) {
    return new Response('say how long the file is', { status: 411 });
  }

  // Refused on its type and length before a byte of it is read.
  const result = await capability.actByName('files.upload', {
    mediaType: request.headers.get('content-type') ?? '',
    bytes: length,
  });

  if (result.kind !== 'done') {
    return Response.json(result, { status: 403 });
  }

  const file = uploaded.parse(result.value).file;

  const bytes = await request.bytes();

  // The name goes with the bytes and never in the action, which the log keeps.
  const written = await web.writeUpload(file, {
    name: url.searchParams.get('name') ?? '',
    bytes,
  });

  return written.kind === 'stored'
    ? Response.json({ file })
    : Response.json(written, { status: 422 });
}

async function answerDownload(
  capability: OperationCapability,
  fileID: string,
  readBytes: FilesPort['readOpened'] | FilesPort['readThumbnail'],
): Promise<Response> {
  const result = await capability.actByName('files.open', { file: fileID });

  if (result.kind !== 'done') {
    return Response.json(result, { status: 403 });
  }

  const read = await readBytes(fileID);

  if (read.kind !== 'read') {
    return new Response('not found', { status: 404 });
  }

  return new Response(read.bytes, {
    headers: {
      'content-type': pickServedType(read.file.mediaType),
      'content-disposition': `attachment; filename*=UTF-8''${encodeURIComponent(read.file.name)}`,
      'x-content-type-options': 'nosniff',
      'cache-control': 'private, no-store',
    },
  });
}
