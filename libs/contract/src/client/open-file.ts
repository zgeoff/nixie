import type { NixieLinkOptions } from '../link/build-rpc-link.ts';
import { makeLinkFetch } from '../link/make-link-fetch.ts';

// A file nixie opened to you, with the name and type it is served under; the action result of
// files.open when it did not open; or bytes nixie no longer holds.
export type OpenedFile =
  | { readonly kind: 'opened'; readonly file: File }
  | { readonly kind: 'refused'; readonly result: unknown }
  | { readonly kind: 'missing' };

const FILES_PATH = 'rpc/files/';

// Fetches a file's bytes from nixie's file route, which acts files.open for you first. Anything
// that is not a picture comes back typed as bytes to download.
export async function openFile(options: NixieLinkOptions, fileID: string): Promise<OpenedFile> {
  const baseURL = typeof options.baseURL === 'string' ? options.baseURL : options.baseURL();

  const base = new URL(baseURL);

  const prefix = base.pathname.replaceAll(/^\/+|\/+$/gu, '');
  const path = `${prefix === '' ? '' : `${prefix}/`}${FILES_PATH}${encodeURIComponent(fileID)}`;
  const send = makeLinkFetch(options.fetch);

  const response = await send(`${base.origin}/${path}${base.search}`, {
    method: 'GET',
    headers: pickStaticHeaders(options.headers),
  });

  if (response.status === 403) {
    const result: unknown = await response.json();

    return { kind: 'refused', result };
  }

  if (!response.ok) {
    return { kind: 'missing' };
  }

  const blob = await response.blob();

  const name = pickFileName(response.headers.get('content-disposition'), fileID);

  return { kind: 'opened', file: new File([blob], name, { type: blob.type }) };
}

// Only headers given as plain strings go on a file request; a header the link works out per call is
// for oRPC's own calls.
function pickStaticHeaders(headers: NixieLinkOptions['headers']): Record<string, string> {
  if (typeof headers !== 'object') {
    return {};
  }

  return Object.fromEntries(
    Object.entries(headers).filter(
      (entry): entry is [string, string] => typeof entry[1] === 'string',
    ),
  );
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
