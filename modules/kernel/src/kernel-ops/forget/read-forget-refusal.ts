import type { SubjectRef } from '../../core-tier/types.ts';
import type { KernelContext, KernelReadTx } from '../../kernel-parts.ts';
import type { ForgetRefusal } from '../../types.ts';

interface RefusedForget {
  readonly kind: 'refused';
  readonly refusal: ForgetRefusal;
}

// Why the user can't forget the subject, or null when they can. Every record of the kernel's own but
// an action holds no words that don't go with their action.
export async function readForgetRefusal(
  ktx: KernelReadTx,
  context: Pick<KernelContext, 'forgetKinds' | 'log'>,
  named: SubjectRef,
): Promise<RefusedForget | null> {
  const subject = { type: named.type, id: named.id };
  const owner = subject.type.split('.')[0] ?? subject.type;

  if (context.forgetKinds.get(subject.type) === 'never') {
    return { kind: 'refused', refusal: { code: 'never-forgotten', subject, endedBy: owner } };
  }

  const isKept = owner === 'events' || (owner === 'kernel' && subject.type !== 'kernel.action');

  if (isKept) {
    return { kind: 'refused', refusal: { code: 'kept-by-nixie', subject } };
  }

  const isKnown = await context.log.probeHeld(ktx.tx, subject);

  return isKnown ? null : { kind: 'refused', refusal: { code: 'unknown-subject', subject } };
}
