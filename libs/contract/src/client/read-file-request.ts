import type { NixieLinkOptions } from '../link/build-rpc-link.ts';

export interface FileCall {
  // the file, or an empty string for a new one
  readonly fileID: string;
  readonly query: Readonly<Record<string, string>>;

  // the operation that decides the request, and its input, for a headers callback
  readonly operation: string;
  readonly input: unknown;
}

const FILES_PATH = 'rpc/files/';

// Where nixie's file route answers this request, and the link's own headers for it.
export async function readFileRequest(
  options: NixieLinkOptions,
  call: FileCall,
): Promise<{ readonly url: string; readonly headers: Headers }> {
  const baseURL = typeof options.baseURL === 'string' ? options.baseURL : options.baseURL();

  const url = new URL(baseURL);

  const prefix = url.pathname.replaceAll(/^\/+|\/+$/gu, '');

  url.pathname = `${prefix === '' ? '' : `${prefix}/`}${FILES_PATH}${encodeURIComponent(call.fileID)}`;
  url.hash = '';

  for (const [name, value] of Object.entries(call.query)) {
    url.searchParams.set(name, value);
  }

  const headers = await readHeaders(options.headers, call);

  return { url: url.href, headers };
}

// The link's headers in every form it takes: an object, a Headers, or a callback that works them out
// per call, which a file request calls with its operation and input.
async function readHeaders(headers: NixieLinkOptions['headers'], call: FileCall): Promise<Headers> {
  const given =
    typeof headers === 'function'
      ? await headers({ context: {} }, call.operation.split('.'), call.input)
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
