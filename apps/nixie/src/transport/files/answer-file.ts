import type { FilesWeb } from '@heynixie/files';
import type { Awaitable } from '@heynixie/kernel';
import { z } from 'zod';
import type { Caller, SignIn } from '../types.ts';
import { pickServedType } from './pick-served-type.ts';

export const FILES_PATH = '/rpc/files/';

// Files in and out, each decided by an ordinary operation of the session that asks, so its column,
// the rules and the record hold here too. Only the bytes go round the action.
export function answerFile(
  web: FilesWeb | null,
  signIn: SignIn,
  request: Request,
): Awaitable<Response> {
  const url = new URL(request.url);

  const fileID = url.pathname.slice(FILES_PATH.length);

  if (signIn.kind !== 'signed-in') {
    return new Response(null, { status: signIn.kind === 'signed-out' ? 401 : 503 });
  }

  if (web === null) {
    return new Response('not found', { status: 404 });
  }

  if (request.method === 'POST' && fileID === '') {
    return answerUpload(web, signIn.caller, request, url);
  }

  return request.method === 'GET' && fileID !== ''
    ? answerDownload(web, signIn.caller, fileID)
    : new Response('not found', { status: 404 });
}

const uploaded = z.object({ file: z.string() });

async function answerUpload(
  web: FilesWeb,
  caller: Caller,
  request: Request,
  url: URL,
): Promise<Response> {
  const length = Number(request.headers.get('content-length') ?? '');

  if (!Number.isSafeInteger(length) || length < 1) {
    return new Response('say how long the file is', { status: 411 });
  }

  // Refused on its type and length before a byte of it is read.
  const result = await caller.capability.actUnchecked('files.upload', {
    name: url.searchParams.get('name') ?? '',
    mediaType: request.headers.get('content-type') ?? '',
    bytes: length,
  });

  if (result.kind !== 'done') {
    return Response.json(result, { status: 403 });
  }

  const file = uploaded.parse(result.value).file;

  const bytes = await request.bytes();
  const stored = await web.writeUpload(file, bytes);

  return stored === 'stored'
    ? Response.json({ file })
    : new Response('the file is not what it said it was', { status: 422 });
}

const opened = z.object({ name: z.string(), mediaType: z.string() });

async function answerDownload(web: FilesWeb, caller: Caller, fileID: string): Promise<Response> {
  const result = await caller.capability.actUnchecked('files.open', { file: fileID });

  if (result.kind !== 'done') {
    return new Response('not found', { status: 404 });
  }

  const read = await web.readOpened(fileID);

  if (read.kind !== 'read') {
    return new Response('not found', { status: 404 });
  }

  const info = opened.parse(result.value);

  return new Response(read.bytes, {
    headers: {
      'content-type': pickServedType(info.mediaType),
      'content-disposition': `attachment; filename*=UTF-8''${encodeURIComponent(info.name)}`,
      'x-content-type-options': 'nosniff',
      'cache-control': 'private, no-store',
    },
  });
}
