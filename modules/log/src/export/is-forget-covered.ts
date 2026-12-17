import type { ForgetCoverage } from './types';

// A key belongs to a forget when an erasure named it, its family or its thread.
export function isForgetCovered(
  keyID: string | null,
  thread: string | null,
  coverage: ForgetCoverage,
): boolean {
  return (
    (keyID !== null &&
      (coverage.keyIDs.has(keyID) ||
        coverage.families.some((family) => keyID === family || keyID.startsWith(`${family}/`)))) ||
    (thread !== null && coverage.threads.has(thread))
  );
}
