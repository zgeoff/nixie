import type { ForgetCall, SubjectRef, WebModule } from '../modules/types.ts';

// The one action a forget runs: the one that was given for the subject, or else its owner's own
// forget, or else the kernel's. null when more than one was given, because nothing says which to run.
export function pickForgetCall(
  subject: SubjectRef,
  owner: WebModule | undefined,
  given: readonly ForgetCall[],
): ForgetCall | null {
  if (given.length > 1) {
    return null;
  }

  return (
    given[0] ?? owner?.forgets?.(subject) ?? { operation: 'kernel.forget', input: { subject } }
  );
}
