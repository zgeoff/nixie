import { parseIPAddress } from './parse-ip-address.ts';
import type { IPRange } from './types.ts';

// An address alone is a range of one. Throws for text that is neither an address nor a network.
export function parseIPRange(text: string): IPRange {
  const [address = '', prefixText] = text.split('/');
  const parsed = parseIPAddress(address);
  const bits = parsed?.family === 4 ? 32 : 128;
  const prefix = prefixText === undefined ? bits : Number(prefixText);

  if (parsed === null || !/^\d{1,3}$/u.test(prefixText ?? '0') || prefix > bits) {
    throw new Error(`${text} is not an address or a network`);
  }

  return { family: parsed.family, base: parsed.value, prefix };
}
