import { z } from 'zod';
import type { NixieLinkOptions } from '../link/build-rpc-link.ts';
import { makeLinkFetch } from '../link/make-link-fetch.ts';
import { toStatusError } from '../link/to-status-named-error.ts';
import { readFileRefusal } from './read-file-refusal.ts';
import { readFileRequest } from './read-file-request.ts';

// The ID of a file nixie took, or why it took none: the action result of the upload, or what was
// wrong with the bytes.
export type UploadedFile =
  | { readonly kind: 'uploaded'; readonly fileID: string }
  | { readonly kind: 'refused'; readonly result: unknown };

export interface UploadOptions {
  // stops the upload when it aborts
  readonly signal?: AbortSignal;
}

const answerSchema = z.object({ file: z.string() });

// Sends a file's bytes to nixie's file route, which starts the upload as an action of yours first. Any other
// failed answer, such as a refused session, throws the oRPC error its status names, as an oRPC call
// does.
export async function uploadFile(
  options: NixieLinkOptions,
  file: File,
  uploadOptions: UploadOptions = {},
): Promise<UploadedFile> {
  // the route takes no body without a length
  if (file.size === 0) {
    return { kind: 'refused', result: { kind: 'empty' } };
  }

  const send = makeLinkFetch(options.fetch);

  const request = await readFileRequest(options, {
    fileID: '',
    query: { name: file.name },
    path: ['files', 'upload'],
    input: { mediaType: file.type, bytes: file.size },
  });

  const mediaType = file.type === '' ? 'application/octet-stream' : file.type;

  request.headers.set('content-type', mediaType);

  const response = await send(request.url, {
    method: 'POST',
    headers: request.headers,
    body: file,
    ...uploadOptions,
  });

  if (response.status === 403 || response.status === 422) {
    return { kind: 'refused', result: await readFileRefusal(response) };
  }

  if (!response.ok) {
    throw toStatusError(response, `the file route answered HTTP ${String(response.status)}`);
  }

  const answer: unknown = await response.json();

  return { kind: 'uploaded', fileID: answerSchema.parse(answer).file };
}
