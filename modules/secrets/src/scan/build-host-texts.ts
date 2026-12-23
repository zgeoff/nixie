import { domainToUnicode } from 'node:url';
import { toOneCase } from './to-one-case.ts';

// The host of an address as a lookup gets it, and with its letters outside ASCII written out, because
// a lookup encodes those. Empty for a text that is no address.
export function buildHostTexts(address: string): readonly string[] {
  const host = URL.parse(address)?.hostname ?? '';

  return host === '' ? [] : [...new Set([host, toOneCase(domainToUnicode(host))])];
}
