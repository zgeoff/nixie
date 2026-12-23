import type { SubjectRef } from '../../core-tier/types.ts';
import type { KernelContext } from '../../kernel-parts.ts';
import type { ForgetRefusal, KernelScope, ReadTx } from '../../types.ts';

// Why the user can't forget the subject, or null when they can. Every record of the kernel's own but
// an action holds no words that don't go with their action.
export async function readForgetRefusal(
  tx: Pick<ReadTx<KernelScope>, 'readSubjectState'>,
  context: Pick<KernelContext, 'neverForgotten'>,
  named: SubjectRef,
): Promise<{ readonly kind: 'refused'; readonly refusal: ForgetRefusal } | null> {
  const subject = { type: named.type, id: named.id };
  const owner = subject.type.split('.')[0] ?? subject.type;

  if (context.neverForgotten.has(subject.type)) {
    return { kind: 'refused', refusal: { code: 'never-forgotten', subject, endedBy: owner } };
  }

  const isKept = owner === 'events' || (owner === 'kernel' && subject.type !== 'kernel.action');

  if (isKept) {
    return { kind: 'refused', refusal: { code: 'kept-by-nixie', subject } };
  }

  const state = await tx.readSubjectState(subject);

  return state === 'unknown'
    ? { kind: 'refused', refusal: { code: 'unknown-subject', subject } }
    : null;
}
