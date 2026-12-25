import type { ScreensOptions } from '../types.ts';

export type Hop =
  | { readonly kind: 'hop'; readonly url: string }
  | { readonly kind: 'refused'; readonly reason: string };

// Where a redirect leads, when nixie may follow it: only on the same site over https, to an address
// that holds no secret. The address it gives is the one that was checked.
export function parseHop(
  from: string,
  location: string,
  scanText: ScreensOptions['scanText'],
): Hop {
  if (!URL.canParse(location, from)) {
    return { kind: 'refused', reason: 'the site sent nixie on to no address' };
  }

  const next = new URL(location, from);

  const hasSignIn = next.username !== '' || next.password !== '';

  if (next.protocol !== 'https:' || next.origin !== new URL(from).origin || hasSignIn) {
    return { kind: 'refused', reason: 'the site sent nixie on to another site' };
  }

  next.hash = '';

  return scanText(next.href, { shapes: true, isAddress: true }) === null
    ? { kind: 'hop', url: next.href }
    : { kind: 'refused', reason: 'the site sent nixie on to an address that holds a secret' };
}
