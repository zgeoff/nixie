import type { ForgetCall, SubjectRef, WebModule } from '../modules/types.ts';

// The one action a forget runs: what a module described for this subject, or else the forget of the
// module that owns the subject, or else the kernel's.
export function pickForgetCall(
  subject: SubjectRef,
  owner: WebModule<string> | undefined,
  described: ForgetCall | undefined,
): ForgetCall {
  return (
    described ?? owner?.forgets?.(subject) ?? { operation: 'kernel.forget', input: { subject } }
  );
}
