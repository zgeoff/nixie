import type { IDSource } from '@heynixie/kernel';

// Random IDs and bytes from the platform's secure source.
export const systemIDs: IDSource = {
  uuid: () => crypto.randomUUID(),
  bytes: (count) => crypto.getRandomValues(new Uint8Array(count)),
};
