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
  context: Pick<KernelContext, 'log'>,
  named: SubjectRef,
): Promise<RefusedForget | null> {
  const subject = { type: named.type, id: named.id };
  const owner = subject.type.split('.')[0] ?? subject.type;

  // Kept in the store, so the answer is the same while a start leaves the feature out.
  const never = await ktx.db
    .selectFrom('kernel_never_forgotten')
    .select('subject_type')
    .where('subject_type', '=', subject.type)
    .executeTakeFirst();

  if (never !== undefined) {
    return { kind: 'refused', refusal: { code: 'never-forgotten', subject, endedBy: owner } };
  }

  const isKept = owner === 'events' || (owner === 'kernel' && subject.type !== 'kernel.action');

  if (isKept) {
    return { kind: 'refused', refusal: { code: 'kept-by-nixie', subject } };
  }

  const isKnown = await readIsKnown(ktx, context, subject);

  return isKnown ? null : { kind: 'refused', refusal: { code: 'unknown-subject', subject } };
}

// A subject with no event of its own can still have copies in other events, or work in its cause.
async function readIsKnown(
  ktx: KernelReadTx,
  context: Pick<KernelContext, 'log'>,
  subject: SubjectRef,
): Promise<boolean> {
  const isHeld = await context.log.probeHeld(ktx.tx, subject);

  if (isHeld) {
    return true;
  }

  const caused = await ktx.db
    .selectFrom('kernel_action_causes')
    .select('action_id')
    .where('subject_type', '=', subject.type)
    .where('subject_id', '=', subject.id)
    .limit(1)
    .executeTakeFirst();

  return caused !== undefined;
}
