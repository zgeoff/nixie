import { EVERYTHING, PAUSED_REASON } from '../../holds/constants.ts';
import { writeHold } from '../../holds/write-hold.ts';
import type { KernelOperationEntry, KernelOpsKit } from '../../kernel-parts.ts';
import type { KernelScope, Operation } from '../../types.ts';
import { KERNEL_OP_SCHEMAS } from '../kernel-op-schemas.ts';
import type { NoInput } from '../types.ts';
import { HOLD_IMPACT } from './constants.ts';

export function buildPauseEntry(kit: KernelOpsKit): KernelOperationEntry {
  const operation: Operation<KernelScope, NoInput, null> = {
    description:
      'Pauses nixie: no new turn starts, nothing more is sent and no timer fires until it is resumed. Messages still arrive, and what has begun ends on its own.',
    input: KERNEL_OP_SCHEMAS.actorsRequest,
    output: KERNEL_OP_SCHEMAS.nothing,
    impact: () => HOLD_IMPACT,
    describe: () => ({ sentence: 'Pause nixie.', fields: [] }),
    apply: async (tx) => {
      await writeHold(kit.context, kit.enter(tx), {
        kind: 'held',
        subject: EVERYTHING,
        reason: PAUSED_REASON,
      });

      return { kind: 'done', value: null };
    },
  };

  return { operation, outside: null, impact: null };
}
