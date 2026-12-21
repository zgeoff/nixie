import { parseIPAddress } from './parse-ip-address.ts';

// Whether the text is a range the network can deny: an address, or a network as an address and a
// prefix length, such as 198.51.100.0/24 or 2001:db8::/32.
export function isIPRange(text: string): boolean {
  const [address = '', prefixText, ...rest] = text.split('/');
  const parsed = parseIPAddress(address);

  if (parsed === null || rest.length > 0) {
    return false;
  }

  if (prefixText === undefined) {
    return true;
  }

  const bits = parsed.family === 4 ? 32 : 128;

  return /^\d{1,3}$/u.test(prefixText) && Number(prefixText) <= bits;
}
