import { isIPv4 } from 'node:net';
import type { Reach } from '@heynixie/kernel';
import type { ProviderProfile } from '../types.ts';
import { PRIVATE_IPV4 } from './private-ipv4.ts';

// Where a profile's requests go. A base URL that gives a private address names that address alone as
// the range, because the person who set it named the machine. One that gives a loopback address needs
// its origin in the deployment's local origins.
export function pickModelReach(profile: Pick<ProviderProfile, 'baseURL'>): Reach {
  const url = new URL(profile.baseURL);

  const host = url.hostname;

  return isIPv4(host) && PRIVATE_IPV4.check(host, 'ipv4')
    ? { origin: url.origin, within: `${host}/32` }
    : { origin: url.origin };
}
