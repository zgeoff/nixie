import type { WiredRead } from '@heynixie/kernel';

// The operation as it is installed now, or undefined for one that nothing declares.
export function readListed(wired: WiredRead, operation: string) {
  return wired.readInstalled().operations.find((listed) => listed.operation === operation);
}
