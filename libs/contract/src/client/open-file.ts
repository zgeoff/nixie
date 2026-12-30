import type { NixieLinkOptions } from '../link/build-rpc-link.ts';
import { makeLinkFetch } from '../link/make-link-fetch.ts';
import { toStatusError } from '../link/to-status-named-error.ts';
import { readFileRefusal } from './read-file-refusal.ts';
import { readFileRequest } from './read-file-request.ts';

// A file nixie opened to you, with the name and type it is served under; the action result of
// the open when it did not open; or bytes nixie no longer holds.
export type OpenedFile =
  | { readonly kind: 'opened'; readonly file: File }
  | { readonly kind: 'refused'; readonly result: unknown }
  | { readonly kind: 'missing' };

export interface OpenFileOptions {
  // A small WebP of a picture. A file that has none is missing.
  readonly size?: 'thumbnail';

  // One of a feature's own downloads, by its name. The ID is then the download's, and not a file's.
  readonly download?: string;
  readonly signal?: AbortSignal;
}

// Fetches a file's bytes from nixie's file route, which opens it as an action of yours first. Anything
// that is not a picture comes back typed as bytes to download. Any other failed answer, such as a
// refused session, throws the oRPC error its status names, as an oRPC call does.
export async function openFile(
  options: NixieLinkOptions,
  fileID: string,
  opening: OpenFileOptions = {},
): Promise<OpenedFile> {
  const send = makeLinkFetch(options.fetch);

  const request = await readFileRequest(options, {
    fileID,
    ...(opening.download === undefined ? {} : { download: opening.download }),
    query: opening.size === undefined ? {} : { size: opening.size },
    path: ['files', 'open'],
    input: { file: fileID },
  });

  const response = await send(request.url, {
    method: 'GET',
    headers: request.headers,
    ...(opening.signal === undefined ? {} : { signal: opening.signal }),
  });

  if (response.status === 403) {
    return { kind: 'refused', result: await readFileRefusal(response) };
  }

  if (response.status === 404) {
    return { kind: 'missing' };
  }

  if (!response.ok) {
    throw toStatusError(response, `the file route answered HTTP ${String(response.status)}`);
  }

  const blob = await response.blob();

  const name = pickFileName(response.headers.get('content-disposition'), fileID);

  return { kind: 'opened', file: new File([blob], name, { type: blob.type }) };
}

const NAME_PREFIX = "filename*=UTF-8''";

function pickFileName(disposition: string | null, fallback: string): string {
  const at = disposition?.indexOf(NAME_PREFIX) ?? -1;

  if (disposition === null || at < 0) {
    return fallback;
  }

  try {
    return decodeURIComponent(disposition.slice(at + NAME_PREFIX.length));
  } catch {
    return fallback;
  }
}
