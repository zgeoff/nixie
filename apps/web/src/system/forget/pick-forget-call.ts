import type { ForgetCall, ForgetDescription, SubjectRef, WebModule } from '../modules/types.ts';

// The one action a forget runs: what the module that owns the subject described, or else that
// module's own forget, or else the kernel's.
export function pickForgetCall(
  subject: SubjectRef,
  owner: WebModule | undefined,
  described: ForgetDescription | null,
): ForgetCall {
  return (
    described?.forget ??
    owner?.forgets?.(subject) ?? { operation: 'kernel.forget', input: { subject } }
  );
}
