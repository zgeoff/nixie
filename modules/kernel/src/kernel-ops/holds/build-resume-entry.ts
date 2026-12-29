import { EVERYTHING, HOLD_KINDS, PAUSED_REASON, RESTORED_REASON } from '../../holds/constants.ts';
import { writeHold } from '../../holds/write-hold.ts';
import type { KernelOperationEntry, KernelOpsKit } from '../../kernel-parts.ts';
import type { KernelOperations } from '../../types.ts';
import { KERNEL_TOOL_NAMES } from '../constants.ts';
import { KERNEL_OP_SCHEMAS } from '../kernel-op-schemas.ts';
import { HOLD_IMPACT } from './constants.ts';
import { describeUnknownSubject, readSubjectRefusal } from './read-subject-refusal.ts';

const DESCRIPTION = [
  'Resumes nixie after a pause or a restore, and runs each approval that waited for it.',
  'Name one subject to let the approved actions and sends that belong to it or use it go on while the rest stays paused. A hold that a feature set on it, such as a limit, still stands.',
].join(' ');

export function buildResumeEntry(kit: KernelOpsKit): KernelOperationEntry {
  const operation: KernelOperations['kernel.resume'] = {
    toolName: KERNEL_TOOL_NAMES['kernel.resume'],
    description: DESCRIPTION,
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

        const pause = await ktx.db
          .selectFrom('kernel_holds')
          .select('reason')
          .where('subject_type', '=', EVERYTHING.type)
          .where('subject_id', '=', EVERYTHING.id)
          .where('reason', '=', PAUSED_REASON)
          .executeTakeFirst();

        // Only a pause lets a subject through. Recorded with none standing, the let-through would
        // outlive no pause and let the subject through the next one.
        if (pause !== undefined) {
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
