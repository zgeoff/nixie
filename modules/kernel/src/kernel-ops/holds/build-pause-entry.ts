import { EVERYTHING, PAUSED_REASON } from '../../holds/constants.ts';
import { writeHold } from '../../holds/write-hold.ts';
import type { KernelOperationEntry, KernelOpsKit } from '../../kernel-parts.ts';
import type { KernelOperations } from '../../types.ts';
import { KERNEL_OP_SCHEMAS } from '../kernel-op-schemas.ts';
import { HOLD_IMPACT } from './constants.ts';
import { describeUnknownSubject, readSubjectRefusal } from './read-subject-refusal.ts';

export function buildPauseEntry(kit: KernelOpsKit): KernelOperationEntry {
  const operation: KernelOperations['kernel.pause'] = {
    description:
      'Pauses nixie: no new turn starts, nothing more is sent and no timer fires until it is resumed. Messages still arrive, and what has begun ends on its own. Name one subject, such as a thread, to pause only its work.',
    input: KERNEL_OP_SCHEMAS.onlyRequest,
    output: KERNEL_OP_SCHEMAS.nothing,
    refusal: KERNEL_OP_SCHEMAS.unknownSubject,
    describeRefusal: describeUnknownSubject,
    impact: () => HOLD_IMPACT,
    describe: (request) => ({
      sentence:
        request.only === undefined
          ? 'Pause nixie.'
          : `Pause ${request.only.type} ${request.only.id}.`,
      fields: [],
    }),
    apply: async (tx, request) => {
      const refused =
        request.only === undefined ? null : await readSubjectRefusal(tx, request.only);

      if (refused !== null) {
        return refused;
      }

      await writeHold(kit.context, kit.enter(tx), {
        kind: 'held',
        subject: request.only ?? EVERYTHING,
        reason: PAUSED_REASON,
      });

      return { kind: 'done', value: null };
    },
  };

  return { operation, outside: null, impact: null };
}
