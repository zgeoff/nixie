import type { ScreensRead } from '../types.ts';

// Finds a package by its name and version, which the store never holds in the clear.
export function buildPackageDigest(tx: Pick<ScreensRead, 'fingerprint'>, spec: string): string {
  return tx.fingerprint(`package:${spec}`);
}
