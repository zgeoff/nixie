import type { PayloadOpened } from '@heynixie/kernel';

// The short ID sealed with one version, or null when its feature gave none.
export function findSecretShortID(opened: PayloadOpened | undefined): string | null {
  const shortID = opened?.kind === 'present' ? opened.payload['shortID'] : null;

  return typeof shortID === 'string' ? shortID : null;
}
