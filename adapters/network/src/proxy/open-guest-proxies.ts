import { makeAddressCheck } from '../address/make-address-check.ts';
import type { NetworkOptions } from '../types.ts';
import { openRuledProxies } from './open-ruled-proxies.ts';
import type { GuestProxies } from './types.ts';

// The proxies that sandboxes on the public web leave through. Each checks every address of the host
// a guest names, and scans what it can read before it connects.
export function openGuestProxies(options: NetworkOptions): GuestProxies {
  return openRuledProxies(options.resolveHost, {
    check: makeAddressCheck(options.deniedRanges),
    refusal: 'which is not a public address',
  });
}
