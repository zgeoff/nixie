import type { SubjectRef } from '../../core-tier/types.ts';
import type { KernelContext, KernelReadTx } from '../../kernel-parts.ts';
import { isSendAway } from '../../sends/is-send-away.ts';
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

  // The kernel owns the action itself. A send can also have private files.
  // A tool server may have disconnected while the feature that ran it is still here.
  if (subject.type === 'kernel.action') {
    const send = await ktx.db
      .selectFrom('kernel_sends')
      .select(['operation', 'brought_by'])
      .where('action_id', '=', subject.id)
      .executeTakeFirst();

    if (send !== undefined && isSendAway(context.operations, send)) {
      const feature = send.brought_by ?? send.operation.slice(0, send.operation.indexOf('.'));

      return { kind: 'refused', refusal: { code: 'never-forgotten', subject, endedBy: feature } };
    }
  } else if (!context.operations.hasFeature(owner)) {
    return { kind: 'refused', refusal: { code: 'never-forgotten', subject, endedBy: owner } };
  }

  return null;
}
