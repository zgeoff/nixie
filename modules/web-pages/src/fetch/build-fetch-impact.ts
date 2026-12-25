import type { Impact } from '@heynixie/kernel';
import type { PageAddress } from '../address/parse-page-address.ts';
import { NOTHING_REACHED } from '../constants.ts';
import type { AddressTarget } from './read-fetch-target.ts';

// Each site that nixie knows of before the call: the one asked for, the one it asks in its place, and
// the one that a stored copy came from.
export function buildFetchImpact(
  target: AddressTarget,
): Impact & Required<Pick<Impact, 'price' | 'uses'>> {
  const recent = target.recent === null ? null : URL.parse(target.recent.url);

  const addresses = [target.given, target.rewritten].filter(
    (address): address is PageAddress => address !== null,
  );

  const hosts = new Set([
    ...addresses.map((address) => address.host),
    ...(recent === null ? [] : [recent.hostname]),
  ]);

  const origins = new Set([
    ...addresses.flatMap((address) => address.origins),
    ...(recent === null ? [] : [recent.origin]),
  ]);

  return {
    ...NOTHING_REACHED,
    destinations: [...hosts].map((id) => ({ kind: 'host', id })),
    contacts: [...origins],
  };
}
