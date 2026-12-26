import type { ServerAddress } from '../types.ts';

// The parts of an address that was already read and checked.
export function toServerAddress(url: string, within: string | null): ServerAddress {
  const parsed = new URL(url);

  return { url, origin: parsed.origin, path: parsed.pathname, within };
}
