import type { FailureKind } from '../../types.ts';

// Whether the request ended because of the sandbox it ran in, so the model never answered.
export function isSandboxFailure(error: FailureKind | null): boolean {
  return error === 'sandbox' || error === 'out_of_memory';
}
