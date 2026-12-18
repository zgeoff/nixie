import { EVERYTHING, HOLD_KINDS, PAUSED_REASON, RESTORED_REASON } from '../../holds/constants.ts';
import { readIsAllHeld } from '../../holds/read-holds.ts';
import { writeHold } from '../../holds/write-hold.ts';
import type { KernelOperationEntry, KernelOpsKit } from '../../kernel-parts.ts';
import type { KernelOperations } from '../../types.ts';
import { KERNEL_OP_SCHEMAS } from '../kernel-op-schemas.ts';
import { HOLD_IMPACT } from './constants.ts';
import { describeUnknownSubject, readSubjectRefusal } from './read-subject-refusal.ts';

export function buildResumeEntry(kit: KernelOpsKit): KernelOperationEntry {
  const operation: KernelOperations['kernel.resume'] = {
    description:
      'Resumes nixie after a pause or a restored backup. Name one subject, such as a thread, to resume only its work. A limit on it still stands.',
    input: KERNEL_OP_SCHEMAS.onlyRequest,
    output: KERNEL_OP_SCHEMAS.nothing,
    refusal: KERNEL_OP_SCHEMAS.unknownSubject,
    describeRefusal: describeUnknownSubject,
    impact: () => HOLD_IMPACT,
    describe: (request) => ({
      sentence:
        request.only === undefined
          ? 'Resume nixie.'
          : `Resume ${request.only.type} ${request.only.id}.`,
      fields: [],
    }),
    apply: async (tx, request) => {
      const ktx = kit.enter(tx);

      if (request.only === undefined) {
        for (const reason of [PAUSED_REASON, RESTORED_REASON]) {
          await writeHold(kit.context, ktx, { kind: 'released', subject: EVERYTHING, reason });
        }
      } else {
        const refused = await readSubjectRefusal(tx, request.only);

        if (refused !== null) {
          return refused;
        }

        await writeHold(kit.context, ktx, {
          kind: 'released',
          subject: request.only,
          reason: PAUSED_REASON,
        });

        const isAllHeld = await readIsAllHeld(ktx);

        // Kept for later, it would exempt this from the next pause.
        if (isAllHeld) {
          await ktx.append({
            kind: HOLD_KINDS.letThrough,
            subject: { type: 'kernel.hold', id: ktx.newID() },
            clear: { subject: { type: request.only.type, id: request.only.id } },
          });
        }
      }

      ktx.afterCommit(kit.parts().sends.wake);

      return { kind: 'done', value: null };
    },
  };

  return { operation, outside: null, impact: null };
}
