import { isIPRange } from '@heynixie/network';

// The IP address that the server listens on, or null for anything else, such as a name or a port.
export function parseListenAddress(text: string): string | null {
  const address = text.trim();

  return isIPRange(address) && !address.includes('/') ? address : null;
}
