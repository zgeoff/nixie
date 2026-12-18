import type { KernelOperationEntry, KernelOpsKit } from '../../kernel-parts.ts';
import type { ActionID, ActionResult, KernelScope, Operation } from '../../types.ts';
import { KERNEL_OP_SCHEMAS } from '../kernel-op-schemas.ts';
import { READ_IMPACT } from './build-activity-entry.ts';

const DESCRIPTION = [
  'Reads what one past action returned, by the ID that kernel.activity lists.',
  'result is null while the action has not ended. A forgotten or expired result reads as failed, and says so.',
  'A private result reads only to whoever asked for it.',
].join(' ');

type ReadResult = Operation<
  KernelScope,
  { readonly actionID: ActionID },
  { readonly result: ActionResult | null },
  { readonly code: 'unknown-action' }
>;

export function buildResultEntry(kit: KernelOpsKit): KernelOperationEntry {
  const operation: ReadResult = {
    description: DESCRIPTION,
    input: KERNEL_OP_SCHEMAS.resultRequest,
    output: KERNEL_OP_SCHEMAS.resultRead,
    refusal: KERNEL_OP_SCHEMAS.resultRefusal,
    describeRefusal: () => 'There is no such action.',
    impact: () => READ_IMPACT,
    describe: () => ({ sentence: 'Read what one action returned.', fields: [] }),
    apply: async (tx, request) => {
      const ktx = kit.enter(tx);

      const row = await ktx.db
        .selectFrom('kernel_actions')
        .select(['actor_id', 'settled_event_id', 'is_account_private'])
        .where('action_id', '=', request.actionID)
        .executeTakeFirst();

      if (row === undefined) {
        return { kind: 'refused', refusal: { code: 'unknown-action' } };
      }

      if (row.settled_event_id === null) {
        return { kind: 'done', value: { result: null } };
      }

      const result = await kit.parts().actions.readResult(ktx, request.actionID);

      // A refusal carries no mark of its own, so one from an operation with private results counts.
      const isPrivate =
        ('isPrivate' in result && result.isPrivate === true) ||
        (row.is_account_private === 1 && (result.kind === 'refused' || result.kind === 'failed'));

      return isPrivate && row.actor_id !== tx.action.actor.id
        ? {
            kind: 'done',
            value: {
              result: {
                kind: 'failed',
                actionID: request.actionID,
                reason: 'only whoever asked for this may read it',
              },
            },
          }
        : { kind: 'done', value: { result } };
    },
  };

  return { operation, outside: null, impact: null, storesResult: false };
}
