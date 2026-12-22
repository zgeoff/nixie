import invariant from 'tiny-invariant';
import type { KernelOperationEntry, KernelOpsKit } from '../../kernel-parts.ts';
import type { KernelOperations } from '../../types.ts';
import { isPrivateResult } from '../decisions/is-private-result.ts';
import { pickShownInput } from '../decisions/pick-shown-input.ts';
import { KERNEL_OP_SCHEMAS } from '../kernel-op-schemas.ts';
import { READ_IMPACT } from './build-activity-entry.ts';

const DESCRIPTION = [
  'Reads what one past action was given and what it returned, by the ID that kernel.activity lists.',
  'result is null while the action has not ended. A result that expired or was forgotten reads as failed, and says which.',
  'input holds the edit when the user edited the action, and says when it was forgotten, is private or is damaged.',
  'A private action reads only to the actor who asked for it.',
].join(' ');

const ONLY_WHOEVER_ASKED = 'only whoever asked for this may read it';

export function buildResultEntry(kit: KernelOpsKit): KernelOperationEntry {
  const operation: KernelOperations['kernel.result'] = {
    description: DESCRIPTION,
    input: KERNEL_OP_SCHEMAS.resultRequest,
    output: KERNEL_OP_SCHEMAS.resultOutput,
    refusal: KERNEL_OP_SCHEMAS.resultRefusal,
    describeRefusal: () => 'There is no such action.',
    impact: () => READ_IMPACT,
    describe: () => ({ sentence: 'Read what one action was given and returned.', fields: [] }),
    apply: async (tx, request) => {
      const ktx = kit.enter(tx);

      const row = await ktx.db
        .selectFrom('kernel_actions')
        .select([
          'operation',
          'actor_id',
          'settled_event_id',
          'described_event_id',
          'is_summary_private',
        ])
        .where('action_id', '=', request.actionID)
        .executeTakeFirst();

      if (row === undefined) {
        return { kind: 'refused', refusal: { code: 'unknown-action' } };
      }

      const actions = kit.parts().actions;

      const result =
        row.settled_event_id === null ? null : await actions.readResult(ktx, request.actionID);

      const view = await actions.readAction(ktx, request.actionID);

      invariant(view !== null, 'an action with a row has a view');

      const installed = kit.context.operations.get(row.operation);
      const isAsker = row.actor_id === tx.action.actor.id;

      const input = pickShownInput({
        input: view.input,
        result,
        isSummaryPrivate: row.described_event_id === null ? null : row.is_summary_private === 1,
        mayBePrivate: installed === undefined || installed.operation.isPrivate !== undefined,
        isAsker,
      });

      if (result === null || isAsker || !isPrivateResult(result, row.is_summary_private === 1)) {
        return { kind: 'done', value: { result, input } };
      }

      return {
        kind: 'done',
        value: {
          result: { kind: 'failed', actionID: request.actionID, reason: ONLY_WHOEVER_ASKED },
          input,
        },
      };
    },
  };

  return { operation, outside: null, impact: null, storesResult: false };
}
