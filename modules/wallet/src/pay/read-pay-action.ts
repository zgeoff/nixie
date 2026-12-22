import type { ActionsTables } from '@heynixie/actions';
import { readRecords } from '@heynixie/log/records';
import type { AllowedBy, PurchaseOrigin } from '../record/allowed-by-schema';
import type { WalletContext } from '../types';

export interface PayAction {
  readonly taskID: string;

  // the rule that allowed the call, or the approval that let it through
  readonly allowedBy: AllowedBy;

  // where the call came from: the conversation, or a task
  readonly origin: PurchaseOrigin;

  // the log sequence of the call record, written just after the wallet prepared the call, or null
  // for an action queued with none
  readonly callSequence: number | null;
}

// The action's task, and what let the call through, read from the decision that the queue stored.
// An approved action takes the ID of the proposal that was approved.
export async function readPayAction(
  context: WalletContext,
  actionID: string,
): Promise<PayAction | null> {
  const row = await context.log.writer.db
    .$extendTables<ActionsTables>()
    .selectFrom('actions')
    .select(['task_id', 'is_approved', 'queued_sequence', 'call_sequence'])
    .where('action_id', '=', actionID)
    .executeTakeFirst();

  if (row === undefined) {
    return null;
  }

  const [queued] = await readRecords(context.log, {
    afterSequence: row.queued_sequence - 1,
    limit: 1,
  });

  const decision = queued?.record.decision;

  return {
    taskID: row.task_id,
    callSequence: row.call_sequence,
    allowedBy: pickAllowedBy(decision, { isApproved: row.is_approved === 1, actionID }),
    origin:
      decision?.inputs?.context === 'conversation'
        ? { kind: 'conversation' }
        : { kind: 'task', task: row.task_id },
  };
}

interface AllowFacts {
  readonly isApproved: boolean;
  readonly actionID: string;
}

function pickAllowedBy(
  decision:
    | {
        readonly rule: { readonly id: string; readonly revision: number } | null;
        readonly lift?: unknown;
      }
    | null
    | undefined,
  facts: AllowFacts,
): AllowedBy {
  if (facts.isApproved) {
    return { kind: 'approval', approval: facts.actionID };
  }

  if (decision?.lift !== undefined) {
    return { kind: 'lift' };
  }

  return decision?.rule === null || decision?.rule === undefined
    ? { kind: 'rule', rule: '', revision: 0 }
    : { kind: 'rule', rule: decision.rule.id, revision: decision.rule.revision };
}
