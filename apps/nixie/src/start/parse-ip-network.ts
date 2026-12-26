import { isIPRange } from '@heynixie/network';

// One network with its prefix length, such as 192.168.1.20/32.
export function parseIPNetwork(text: string): string | null {
  return text.includes('/') && isIPRange(text) ? text : null;
}
