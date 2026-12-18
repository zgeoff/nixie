import type { SubjectRef } from '../../core-tier/types.ts';
import { EVERYTHING, HOLD_KINDS, PAUSED_REASON, RESTORED_REASON } from '../../holds/constants.ts';
import { writeHold } from '../../holds/write-hold.ts';
import type { KernelOperationEntry, KernelOpsKit } from '../../kernel-parts.ts';
import type { KernelScope, Operation } from '../../types.ts';
import { KERNEL_OP_SCHEMAS } from '../kernel-op-schemas.ts';
import { HOLD_IMPACT } from './constants.ts';

export function buildResumeEntry(kit: KernelOpsKit): KernelOperationEntry {
  const operation: Operation<KernelScope, { readonly only?: SubjectRef }, null> = {
    description:
      'Resumes nixie after a pause or a restored backup. Name one subject, such as a thread, to let only its work go on while the rest stays paused.',
    input: KERNEL_OP_SCHEMAS.resumeRequest,
    output: KERNEL_OP_SCHEMAS.nothing,
    impact: () => HOLD_IMPACT,
    describe: (request) => ({
      sentence:
        request.only === undefined
          ? 'Resume nixie.'
          : `Let ${request.only.type} ${request.only.id} go on while the rest stays paused.`,
      fields: [],
    }),
    apply: async (tx, request) => {
      const ktx = kit.enter(tx);

      if (request.only === undefined) {
        for (const reason of [PAUSED_REASON, RESTORED_REASON]) {
          await writeHold(kit.context, ktx, { kind: 'released', subject: EVERYTHING, reason });
        }
      } else {
        await ktx.append({
          kind: HOLD_KINDS.letThrough,
          subject: { type: 'kernel.hold', id: ktx.newID() },
          clear: { subject: { type: request.only.type, id: request.only.id } },
        });
      }

      ktx.afterCommit(kit.parts().sends.wake);

      return { kind: 'done', value: null };
    },
  };

  return { operation, outside: null, impact: null };
}
