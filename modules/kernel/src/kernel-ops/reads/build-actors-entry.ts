import type { KernelOperationEntry, KernelOpsKit } from '../../kernel-parts.ts';
import type { KernelScope, KnownActor, Operation } from '../../types.ts';
import { KERNEL_TOOL_NAMES } from '../constants.ts';
import { KERNEL_OP_SCHEMAS } from '../kernel-op-schemas.ts';
import { READ_IMPACT } from './build-activity-entry.ts';

const DESCRIPTION = [
  'Lists everyone nixie acts for, ordered by role, then each actor added later, retired ones included.',
  'Each has its actor ID and label, with a role for the first kind and a state for the second.',
  'Use it to name who asked for an action or proposal that gives you an actor ID.',
].join(' ');

export function buildActorsEntry(kit: KernelOpsKit): KernelOperationEntry {
  const operation: Operation<
    KernelScope,
    Readonly<Record<string, never>>,
    readonly KnownActor[]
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

      const listed = kit.context.actors.list();

      const managed = new Map(listed.map((entry) => [entry.actor.id, entry]));

      const installed = rows.map((row) => {
        const entry = managed.get(row.actor_id);

        return entry === undefined || entry.state === 'active'
          ? { id: row.actor_id, role: row.role, label: row.label }
          : { id: row.actor_id, role: row.role, label: entry.actor.label, state: entry.state };
      });

      const recorded = new Set(installed.map((actor) => actor.id));

      // A role that a release dropped keeps its record, and that record names it.
      const added = listed
        .filter((entry) => !recorded.has(entry.actor.id))
        .map((entry) => ({
          id: entry.actor.id,
          label: entry.actor.label,
          state: entry.state,
        }));

      return { kind: 'done', value: [...installed, ...added] };
    },
  };

  return { operation, outside: null, impact: null, storesResult: false };
}
