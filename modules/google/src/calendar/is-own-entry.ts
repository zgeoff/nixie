import { parseAddress } from '@heynixie/place-form';

interface Entry {
  readonly email?: string | undefined;
  readonly self?: unknown;
}

// Whether an entry in the list of guests is the account's own.
export function isOwnEntry(entry: Entry, address: string): boolean {
  return entry.self === true || parseAddress(entry.email ?? '') === address;
}
