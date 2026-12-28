import type { KernelOperationEntry, KernelOpsKit } from '../../kernel-parts.ts';
import type { KernelScope, KnownActor, Operation } from '../../types.ts';
import { KERNEL_OP_SCHEMAS } from '../kernel-op-schemas.ts';
import { READ_IMPACT } from './build-activity-entry.ts';

const DESCRIPTION = [
  'Lists everyone nixie acts for, ordered by role, then each actor added later, retired ones included.',
  'Each has its actor ID and label, with a role for the first kind and a state for the second.',
  'Use it to name who asked for an action that kernel.activity or kernel.questions shows by actor ID.',
].join(' ');

export function buildActorsEntry(kit: KernelOpsKit): KernelOperationEntry {
  const operation: Operation<
    KernelScope,
    Readonly<Record<string, never>>,
    readonly KnownActor[]
  > = {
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

      const installed = rows.map((row) => ({ id: row.actor_id, role: row.role, label: row.label }));

      const recorded = new Set(installed.map((actor) => actor.id));

      // A role that a release dropped keeps its record, and that record names it.
      const added = kit.context
        .listAddedActors()
        .filter((listed) => !recorded.has(listed.actor.id))
        .map((listed) => ({
          id: listed.actor.id,
          label: listed.actor.label,
          state: listed.state,
        }));

      return { kind: 'done', value: [...installed, ...added] };
    },
  };

  return { operation, outside: null, impact: null, storesResult: false };
}
