import { isIP } from 'node:net';
import { AddressRefusedError } from './address-refused-error.ts';
import { pickConnectAddress } from './address/pick-connect-address.ts';
import type { AddressCheck } from './address/types.ts';
import type { NetworkOptions } from './types.ts';

export interface AddressLookup {
  readonly resolveHost: NetworkOptions['resolveHost'];
  readonly check: AddressCheck;
  readonly signal: AbortSignal;
}

// Resolves the host once and checks every address it has. An address literal is checked as it is,
// with no lookup.
export async function readCheckedAddress(host: string, lookup: AddressLookup): Promise<string> {
  const addresses = isIP(host) === 0 ? await resolveOrAbort(host, lookup) : [host];
  const picked = pickConnectAddress(host, addresses, lookup.check);

  if (picked.kind === 'refused') {
    throw new AddressRefusedError(picked.reason);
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
    throw new AddressRefusedError(`${host} did not resolve`);
  }
}
