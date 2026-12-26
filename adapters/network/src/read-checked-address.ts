import { isIP } from 'node:net';
import { PlaceRefusedError } from '@heynixie/kernel';
import { pickConnectAddress } from './address/pick-connect-address.ts';
import type { FindAddressRefusal } from './address/types.ts';
import type { NetworkOptions } from './types.ts';

export interface AddressLookup {
  readonly resolveHost: NetworkOptions['resolveHost'];
  readonly findRefusal: FindAddressRefusal;
  readonly signal: AbortSignal;

  // The place that a refusal names.
  readonly origin: string;
}

// Resolves the host once and checks every address it has. An address literal is checked as it is,
// with no lookup.
export async function readCheckedAddress(host: string, lookup: AddressLookup): Promise<string> {
  const addresses = isIP(host) === 0 ? await resolveOrAbort(host, lookup) : [host];
  const picked = pickConnectAddress(host, addresses, lookup.findRefusal);

  if (picked.kind === 'refused') {
    throw new PlaceRefusedError(lookup.origin, picked.reason, { canClear: picked.canClear });
  }

  return picked.address;
}

async function resolveOrAbort(host: string, lookup: AddressLookup): Promise<readonly string[]> {
  lookup.signal.throwIfAborted();

  const aborted = Promise.withResolvers<never>();

  const onAbort = (): void => {
    aborted.reject(lookup.signal.reason);
  };

  lookup.signal.addEventListener('abort', onAbort, { once: true });

  const resolving = readAddresses(host, lookup);

  try {
    return await Promise.race([resolving, aborted.promise]);
  } finally {
    lookup.signal.removeEventListener('abort', onAbort);
  }
}

async function readAddresses(host: string, lookup: AddressLookup): Promise<readonly string[]> {
  try {
    return await lookup.resolveHost(host);
  } catch {
    throw new PlaceRefusedError(lookup.origin, `${host} did not resolve`, { canClear: true });
  }
}
