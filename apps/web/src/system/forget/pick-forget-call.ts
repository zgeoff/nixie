import type { ForgetCall, SubjectRef, WebModule } from '../modules/types.ts';

// The one action a forget runs: what a module described for this subject, or else the forget of the
// module that owns the subject, or else the kernel's. null when more than one was described, because
// nothing says which to run.
export function pickForgetCall(
  subject: SubjectRef,
  owner: WebModule<string> | undefined,
  described: readonly ForgetCall[],
): ForgetCall | null {
  if (described.length > 1) {
    return null;
  }

  return (
    described[0] ?? owner?.forgets?.(subject) ?? { operation: 'kernel.forget', input: { subject } }
  );
}
