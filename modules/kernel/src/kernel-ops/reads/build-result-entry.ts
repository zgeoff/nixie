import type { KernelOperationEntry, KernelOpsKit } from '../../kernel-parts.ts';
import type { ActionResult, KernelOperations } from '../../types.ts';
import { KERNEL_OP_SCHEMAS } from '../kernel-op-schemas.ts';
import { READ_IMPACT } from './build-activity-entry.ts';

const DESCRIPTION = [
  'Reads what one past action returned, by the ID that kernel.activity lists.',
  'result is null while the action has not ended. A result that expired or was forgotten reads as failed, and says which.',
  'A private result reads only to the actor who asked for the action.',
].join(' ');

export const ONLY_WHOEVER_ASKED = 'only whoever asked for this may read it';

export function buildResultEntry(kit: KernelOpsKit): KernelOperationEntry {
  const operation: KernelOperations['kernel.result'] = {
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
        .select(['actor_id', 'settled_event_id', 'is_summary_private'])
        .where('action_id', '=', request.actionID)
        .executeTakeFirst();

      if (row === undefined) {
        return { kind: 'refused', refusal: { code: 'unknown-action' } };
      }

      if (row.settled_event_id === null) {
        return { kind: 'done', value: { result: null } };
      }

      const result = await kit.parts().actions.readResult(ktx, request.actionID);

      const isPrivate = isPrivateResult(result, row.is_summary_private === 1);

      if (!isPrivate || row.actor_id === tx.action.actor.id) {
        return { kind: 'done', value: { result } };
      }

      return {
        kind: 'done',
        value: {
          result: { kind: 'failed', actionID: request.actionID, reason: ONLY_WHOEVER_ASKED },
        },
      };
    },
  };

  return { operation, outside: null, impact: null, storesResult: false };
}

// A refusal or a failure carries no private mark of its own, so one from an action whose words are
// private counts as private too.
function isPrivateResult(result: ActionResult, isSummaryPrivate: boolean): boolean {
  if ('isPrivate' in result && result.isPrivate === true) {
    return true;
  }

  return isSummaryPrivate && (result.kind === 'refused' || result.kind === 'failed');
}
