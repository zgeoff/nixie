import { EVERYTHING, PAUSED_REASON } from '../../holds/constants.ts';
import { writeHold } from '../../holds/write-hold.ts';
import type { KernelOperationEntry, KernelOpsKit } from '../../kernel-parts.ts';
import type { KernelOperations } from '../../types.ts';
import { KERNEL_TOOL_NAMES } from '../constants.ts';
import { KERNEL_OP_SCHEMAS } from '../kernel-op-schemas.ts';
import { HOLD_IMPACT } from './constants.ts';
import { describeUnknownSubject, readSubjectRefusal } from './read-subject-refusal.ts';

const DESCRIPTION = [
  'Pauses nixie: no approved action starts, nothing more is sent and no background work runs until it is resumed.',
  'Messages still arrive, and what has begun ends on its own.',
  'Before pausing everything, tell {{ owner.name }} to resume from the page. Chat stops responding while nixie is paused.',
  'Name one subject to hold only the approved actions and sends that belong to it or use it. A second pause changes nothing.',
].join(' ');

export function buildPauseEntry(kit: KernelOpsKit): KernelOperationEntry {
  const operation: KernelOperations['kernel.pause'] = {
    toolName: KERNEL_TOOL_NAMES['kernel.pause'],
    description: DESCRIPTION,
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

      const ktx = kit.enter(tx);

      await writeHold(kit.context, ktx, {
        kind: 'held',
        subject: request.only ?? EVERYTHING,
        reason: PAUSED_REASON,
      });

      // A caller that waits for a send which is held now hears so at once.
      ktx.afterCommit(kit.parts().sends.wake);

      return { kind: 'done', value: null };
    },
  };

  return { operation, outside: null, impact: null };
}
