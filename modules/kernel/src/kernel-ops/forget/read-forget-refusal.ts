import type { SubjectRef } from '../../core-tier/types.ts';
import type { KernelContext, KernelReadTx } from '../../kernel-parts.ts';
import type { ForgetRefusal } from '../../types.ts';

interface RefusedForget {
  readonly kind: 'refused';
  readonly refusal: ForgetRefusal;
}

export async function readForgetRefusal(
  ktx: KernelReadTx,
  context: Pick<KernelContext, 'forgetKinds' | 'log' | 'operations'>,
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

  if (!isKnown) {
    return { kind: 'refused', refusal: { code: 'unknown-subject', subject } };
  }

  // An absent feature cannot cancel its schedules, revoke a sign-in or find private records.
  // An action can also own private files saved by the feature that ran it.
  if (subject.type === 'kernel.action') {
    const action = await ktx.db
      .selectFrom('kernel_actions')
      .select('operation')
      .where('action_id', '=', subject.id)
      .executeTakeFirst();

    if (action !== undefined && context.operations.get(action.operation) === undefined) {
      const feature = action.operation.split('.')[0] ?? action.operation;

      if (!context.operations.hasFeature(feature)) {
        return { kind: 'refused', refusal: { code: 'never-forgotten', subject, endedBy: feature } };
      }
    }
  } else if (!context.operations.hasFeature(owner)) {
    return { kind: 'refused', refusal: { code: 'never-forgotten', subject, endedBy: owner } };
  }

  return null;
}
