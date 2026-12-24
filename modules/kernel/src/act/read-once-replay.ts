import { pick, toTagged } from '@zgeoff/std';
import type { KernelReadTx, KernelWriteTx } from '../kernel-parts.ts';
import type { ActionID, ActionResult } from '../types.ts';
import { ACTION_SETTLED } from './constants.ts';
import { parseActionClear } from './parse-action-clear.ts';
import { readActionResult } from './read-action-result.ts';
import type { ActDeps } from './types.ts';

export interface OnceKey {
  readonly operation: string;
  readonly once: string;
}

// What the store holds under a key: no action, one that began and has not settled, or what the one
// action became.
export type OnceReplay =
  | { readonly kind: 'none' }
  | { readonly kind: 'unsettled'; readonly actionID: ActionID }
  | { readonly kind: 'result'; readonly result: ActionResult };

const SECRET_RESULT_REASON = 'this ran, and nixie keeps no copy of its secret result';

// Reads the action under the key as it stands now. Other input under the key is diverged; a caller
// that only looks passes a null digest, so no input is compared. A forget that erased the result
// reads as failed.
export async function readOnceReplay(
  deps: ActDeps,
  ktx: KernelReadTx | KernelWriteTx,
  key: OnceKey,
  inputDigest: string | null,
): Promise<OnceReplay> {
  const row = await ktx.db
    .selectFrom('kernel_actions')
    .select(['action_id', 'input_digest', 'settled_event_id'])
    .where('operation', '=', key.operation)
    .where('once_key', '=', key.once)
    .executeTakeFirst();

  if (row === undefined) {
    return { kind: 'none' };
  }

  if (inputDigest !== null && row.input_digest !== inputDigest) {
    return {
      kind: 'result',
      result: { kind: 'diverged', operation: key.operation, once: key.once },
    };
  }

  const actionID = toTagged<ActionID>(row.action_id);

  if (row.settled_event_id === null) {
    return { kind: 'unsettled', actionID };
  }

  const result = await readActionResult(deps, ktx, actionID);

  const secretFields = deps.context.operations.get(key.operation)?.operation.secret?.output ?? [];

  const settled = await deps.context.log.readEnvelope(ktx.tx, row.settled_event_id);

  // An operation that has gone can't say which of its fields are secret, so the event says it too.
  const isDigested =
    settled !== null && parseActionClear(ACTION_SETTLED, settled.clear).isDigested === true;

  // The log keeps only digests of a secret output, which would read as the real value.
  return result.kind === 'done' && (isDigested || secretFields.length > 0)
    ? {
        kind: 'result',
        result: {
          kind: 'failed',
          actionID,
          reason: SECRET_RESULT_REASON,
          ...pick(result, ['edits']),
        },
      }
    : { kind: 'result', result };
}
