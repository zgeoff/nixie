import { pick, toTagged } from '@zgeoff/std';
import { isSameWork } from '../actors/is-same-work.ts';
import type { KernelReadTx, KernelWriteTx } from '../kernel-parts.ts';
import type { ActionID, ActionResult } from '../types.ts';
import { canReachOperation } from './can-reach-operation.ts';
import { ACTION_SETTLED, ACTION_STARTED } from './constants.ts';
import { parseActionClear } from './parse-action-clear.ts';
import { parseWork } from './parse-work.ts';
import { readActionResult } from './read-action-result.ts';
import { readStoppedCause } from './read-stopped-cause.ts';
import type { ActDeps, ActionAsker } from './types.ts';

export interface OnceKey {
  readonly operation: string;
  readonly once: string;
}

interface ReplayRead {
  readonly asker: ActionAsker;
  readonly inputDigest: string | null;
  readonly acceptsMarkedOutput?: boolean;
}

// What the store holds under a key: no action, one that began and has not settled, or what the one
// action became.
export type OnceReplay =
  | { readonly kind: 'none' }
  | { readonly kind: 'unsettled'; readonly actionID: ActionID }
  | { readonly kind: 'result'; readonly result: ActionResult };

const SECRET_RESULT_REASON = 'this ran, and nixie keeps no copy of its secret result';

// Reads the action under the key as it stands now. Other input under the key is diverged, but another
// secret reads as the same. A caller that only looks passes a null digest, so no input is compared. A
// forget that erased the result reads as failed.
export async function readOnceReplay(
  deps: ActDeps,
  ktx: KernelReadTx | KernelWriteTx,
  key: OnceKey,
  read: ReplayRead,
): Promise<OnceReplay> {
  const row = await ktx.db
    .selectFrom('kernel_actions')
    .select([
      'action_id',
      'input_digest',
      'settled_event_id',
      'actor_id',
      'work',
      'started_event_id',
    ])
    .where('operation', '=', key.operation)
    .where('once_key', '=', key.once)
    .executeTakeFirst();

  if (row === undefined) {
    return { kind: 'none' };
  }

  const asker = read.asker;
  const work = parseWork(row.work);

  const hidden = {
    kind: 'result',
    result: { kind: 'unreachable', operation: key.operation },
  } as const;

  if (
    row.actor_id !== asker.actor.id ||
    !isSameWork(work, asker.work) ||
    deps.context.actors.isRetired(asker.actor.id) ||
    (await readStoppedCause(ktx, asker.cause)) !== null
  ) {
    return hidden;
  }

  const installed = deps.context.operations.get(key.operation);

  if (
    work !== undefined &&
    installed !== undefined &&
    !canReachOperation(deps.context, work.caller, installed)
  ) {
    return hidden;
  }

  if (work !== undefined) {
    const event = await deps.context.log.readEnvelope(ktx.tx, row.started_event_id);

    if (event === null) {
      return hidden;
    }

    const clear = parseActionClear(ACTION_STARTED, event.clear);

    if (
      JSON.stringify(clear.onlyUses ?? []) !== JSON.stringify(asker.onlyUses) ||
      (await readStoppedCause(ktx, clear.cause)) !== null
    ) {
      return hidden;
    }
  }

  if (read.inputDigest !== null && row.input_digest !== read.inputDigest) {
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
  const settled = await deps.context.log.readEnvelope(ktx.tx, row.settled_event_id);

  const omitsSecret =
    settled !== null && parseActionClear(ACTION_SETTLED, settled.clear).omitsSecret === true;

  // The log keeps only a mark of a secret output, which would read as the real value.
  return result.kind === 'done' && omitsSecret && read.acceptsMarkedOutput !== true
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
