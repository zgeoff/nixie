import type { NixieLinkOptions } from '../link/build-rpc-link.ts';
import { makeLinkFetch } from '../link/make-link-fetch.ts';
import { toStatusError } from '../link/to-status-named-error.ts';

// A file nixie opened to you, with the name and type it is served under; the action result of
// files.open when it did not open; or bytes nixie no longer holds.
export type OpenedFile =
  | { readonly kind: 'opened'; readonly file: File }
  | { readonly kind: 'refused'; readonly result: unknown }
  | { readonly kind: 'missing' };

const FILES_PATH = 'rpc/files/';

// Fetches a file's bytes from nixie's file route, which acts files.open for you first. Anything
// that is not a picture comes back typed as bytes to download. Any other failed answer, such as a
// refused session, throws the oRPC error its status names, as an oRPC call does.
export async function openFile(options: NixieLinkOptions, fileID: string): Promise<OpenedFile> {
  const baseURL = typeof options.baseURL === 'string' ? options.baseURL : options.baseURL();

  const base = new URL(baseURL);

  const prefix = base.pathname.replaceAll(/^\/+|\/+$/gu, '');
  const path = `${prefix === '' ? '' : `${prefix}/`}${FILES_PATH}${encodeURIComponent(fileID)}`;
  const send = makeLinkFetch(options.fetch);

  const response = await send(`${base.origin}/${path}${base.search}`, {
    method: 'GET',
    headers: await readHeaders(options.headers, fileID),
  });

  if (response.status === 403) {
    const result: unknown = await response.json();

    return { kind: 'refused', result };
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

// The link's headers in every form it takes: an object, a Headers, or a callback that works them out
// per call, which a file request calls as files.open with the file's ID.
async function readHeaders(headers: NixieLinkOptions['headers'], fileID: string): Promise<Headers> {
  const given =
    typeof headers === 'function'
      ? await headers({ context: {} }, ['files', 'open'], { file: fileID })
      : headers;

  if (given === undefined || given instanceof Headers) {
    return new Headers(given);
  }

  const collected = new Headers();

  const entries: readonly (readonly [string, unknown])[] = Object.entries(given);

  for (const [name, value] of entries) {
    const values: readonly unknown[] = Array.isArray(value) ? value : [value];

    for (const one of values) {
      if (typeof one === 'string') {
        collected.append(name, one);
      }
    }
  }

  return collected;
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
