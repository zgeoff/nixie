import type { KernelOperationEntry } from '../../kernel-parts.ts';
import type { InstalledActor, KernelScope, Operation } from '../../types.ts';
import { KERNEL_TOOL_NAMES } from '../constants.ts';
import { KERNEL_OP_SCHEMAS } from '../kernel-op-schemas.ts';
import { READ_IMPACT } from './build-activity-entry.ts';

const DESCRIPTION = [
  'Lists everyone nixie acts for, each with its actor ID, its role and its label, ordered by role.',
  'Use it to name who asked for an action or proposal that gives you an actor ID.',
].join(' ');

export function buildActorsEntry(): KernelOperationEntry {
  const operation: Operation<
    KernelScope,
    Readonly<Record<string, never>>,
    readonly InstalledActor[]
  > = {
    toolName: KERNEL_TOOL_NAMES['kernel.actors'],
    description: DESCRIPTION,
    input: KERNEL_OP_SCHEMAS.actorsRequest,
    output: KERNEL_OP_SCHEMAS.actors,
    impact: () => READ_IMPACT,
    describe: () => ({ sentence: 'List everyone nixie acts for.', fields: [] }),
    apply: async (tx) => {
      const rows = await tx.db
        .selectFrom('kernel_actors')
        .select(['actor_id', 'role', 'label'])
        .orderBy('role')
        .execute();

      return {
        kind: 'done',
        value: rows.map((row) => ({ id: row.actor_id, role: row.role, label: row.label })),
      };
    },
  };

  return { operation, outside: null, impact: null, storesResult: false };
}
