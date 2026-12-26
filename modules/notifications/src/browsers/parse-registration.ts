import { isBrowserKey } from '../push/cipher/is-browser-key.ts';
import type { Registration } from '../types.ts';

export interface GivenRegistration {
  readonly endpoint: string;
  readonly keys: { readonly p256dh: string; readonly auth: string };
}

export type ParsedRegistration =
  | { readonly kind: 'parsed'; readonly registration: Registration }
  | { readonly kind: 'invalid'; readonly path: readonly string[]; readonly message: string };

// What a browser gave, in the one form that nixie keeps, compares and posts to.
export function parseRegistration(given: GivenRegistration): ParsedRegistration {
  const url = URL.parse(given.endpoint);

  if (url?.protocol !== 'https:' || url.username !== '' || url.password !== '') {
    return {
      kind: 'invalid',
      path: ['endpoint'],
      message: 'the endpoint is an https address with no user name in it',
    };
  }

  if (!isBrowserKey(given.keys.p256dh, given.keys.auth)) {
    return {
      kind: 'invalid',
      path: ['keys'],
      message: 'the keys are a P-256 public key and a secret of 16 bytes, in base64url',
    };
  }

  url.hash = '';

  return {
    kind: 'parsed',
    registration: {
      endpoint: url.href,
      origin: url.origin,
      p256dh: Buffer.from(given.keys.p256dh, 'base64url').toString('base64url'),
      auth: Buffer.from(given.keys.auth, 'base64url').toString('base64url'),
    },
  };
}
