import type { PayloadRead } from '../core-tier/types.ts';
import type { KernelReadTx, KernelWriteTx } from '../kernel-parts.ts';
import type { ActionID, ActionResult, UserEdit } from '../types.ts';
import { addEdits } from './add-edits.ts';
import { ACTION_EDITED, ACTION_SETTLED } from './constants.ts';
import { parseActionPayload } from './parse-action-payload.ts';
import { parseOrNull } from './parse-or-null.ts';
import type { ActDeps } from './types.ts';

// The latest settled result of an action, with what the user changed as they approved it. A forgotten
// or expired result reads as failed, naming which, so a caller that replays the action never learns
// what it returned.
export async function readActionResult(
  deps: ActDeps,
  ktx: KernelReadTx | KernelWriteTx,
  actionID: ActionID,
): Promise<ActionResult> {
  const row = await ktx.db
    .selectFrom('kernel_actions')
    .select(['operation', 'settled_event_id', 'input_event_id'])
    .where('action_id', '=', actionID)
    .executeTakeFirst();

  if (row?.settled_event_id === null || row === undefined) {
    throw new Error(`the action ${actionID} has no settled result`);
  }

  const read = await deps.context.log.readPayload(ktx.tx, row.settled_event_id);

  const edits = row.input_event_id === null ? [] : await readEdits(deps, ktx, row.input_event_id);
  const installed = deps.context.operations.get(row.operation);

  return addEdits(pickSettledResult(actionID, read), edits, {
    // Nothing says any more what a gone operation keeps private.
    mayBePrivate: installed === undefined || installed.operation.isPrivate !== undefined,
    scrubText: deps.context.scrubText,
  });
}

// None for an edit that a forget erased.
async function readEdits(
  deps: ActDeps,
  ktx: KernelReadTx | KernelWriteTx,
  editedEventID: string,
): Promise<readonly UserEdit[]> {
  const read = await deps.context.log.readPayload(ktx.tx, editedEventID);

  const edited =
    read.kind === 'present'
      ? parseOrNull(() => parseActionPayload(ACTION_EDITED, read.payload))
      : null;

  return edited?.edits ?? [];
}

// v1's log says an entry's text went because it grew old, and that this is no error, apart from one
// a forget erased.
const EXPIRED_REASON =
  'the result of this action expired: it is old enough that it was removed, which is no error';

const FORGOTTEN_REASON = 'the record of this action was forgotten';

function pickSettledResult(actionID: ActionID, read: PayloadRead): ActionResult {
  if (read.kind === 'present') {
    const stored = parseOrNull(() => parseActionPayload(ACTION_SETTLED, read.payload));

    if (stored === null) {
      return { kind: 'failed', actionID, reason: 'the record of this action is unreadable' };
    }

    if ('routine' in stored) {
      return { kind: 'failed', actionID, reason: 'nixie keeps no result of a routine read' };
    }

    if ('kept' in stored) {
      return { kind: 'failed', actionID, reason: 'nixie keeps no result of this action' };
    }

    return stored.result;
  }

  if (read.kind === 'erased') {
    const reason = read.why === 'expiry' ? EXPIRED_REASON : FORGOTTEN_REASON;

    return { kind: 'failed', actionID, reason };
  }

  return { kind: 'failed', actionID, reason: `the record of this action is ${read.kind}` };
}
