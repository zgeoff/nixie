import type { LeavingRequest } from './types.ts';

export interface PausedRequest {
  readonly url: string;
  readonly method: string;
  readonly headers: Readonly<Record<string, string>>;

  // whether it loads a page into a tab or a frame
  readonly isPageLoad: boolean;
  readonly hasBody: boolean;

  // Each part of the body in base64, and undefined for one that Chromium gives no bytes of, such as a
  // file or a stream.
  readonly bodyParts: readonly (string | undefined)[];
}

// A local request never leaves this machine.
export type PausedVerdict =
  | { readonly kind: 'local' }
  | { readonly kind: 'refused'; readonly refusal: 'unreadable' | 'posts-elsewhere' }
  | { readonly kind: 'leaving'; readonly isEncrypted: boolean; readonly request: LeavingRequest };

const LOCAL_SCHEMES: ReadonlySet<string> = new Set([
  'about:',
  'blob:',
  'chrome:',
  'chrome-error:',
  'chrome-extension:',
  'chrome-untrusted:',
  'data:',
  'devtools:',
]);

// What to do with a request that Chromium holds. One that can't be read whole never leaves: a body
// with a part that has no bytes, a name and password in the address, which go out in a header of
// their own, and a service worker, whose own requests a page could send after it has gone.
export function pickPausedVerdict(paused: PausedRequest): PausedVerdict {
  const url = URL.parse(paused.url);

  if (url === null) {
    return { kind: 'refused', refusal: 'unreadable' };
  }

  if (LOCAL_SCHEMES.has(url.protocol)) {
    return { kind: 'local' };
  }

  if (!isWebAddress(url) || url.username !== '' || url.password !== '') {
    return { kind: 'refused', refusal: 'unreadable' };
  }

  const headers = new Map(
    Object.entries(paused.headers).map(([name, value]) => [name.toLowerCase(), value]),
  );

  const body = buildBodyText(paused);

  if (body === null || headers.has('service-worker')) {
    return { kind: 'refused', refusal: 'unreadable' };
  }

  if (isForeignPost(paused, url, headers.get('origin'))) {
    return { kind: 'refused', refusal: 'posts-elsewhere' };
  }

  const lines = Object.entries(paused.headers).map(([name, value]) => `${name}: ${value}`);
  const head = [`${paused.method} ${url.pathname}${url.search}`, `Host: ${url.host}`, ...lines];

  return {
    kind: 'leaving',
    isEncrypted: url.protocol === 'https:',
    request: { url: paused.url, headers: head.join('\r\n'), body },
  };
}

function isWebAddress(url: URL): boolean {
  return url.protocol === 'https:' || url.protocol === 'http:';
}

// The bytes as UTF-8, and as latin1 too when they are no UTF-8, because a site can read them so. No
// value runs over the zero byte between the two. Null when a part has no bytes to read.
function buildBodyText(paused: PausedRequest): string | null {
  if (!paused.hasBody) {
    return '';
  }

  const parts = paused.bodyParts.filter((part) => part !== undefined);

  if (parts.length === 0 || parts.length !== paused.bodyParts.length) {
    return null;
  }

  const bytes = Buffer.concat(parts.map((part) => Buffer.from(part, 'base64')));
  const text = bytes.toString('utf8');

  return Buffer.from(text, 'utf8').equals(bytes) ? text : `${text}\0${bytes.toString('latin1')}`;
}

function isForeignPost(paused: PausedRequest, url: URL, origin: string | undefined): boolean {
  return (
    paused.isPageLoad && paused.method !== 'GET' && origin !== undefined && origin !== url.origin
  );
}
