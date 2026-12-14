import type { ActionQueue, RegisteredTool } from '../types';
import { buildMessage } from './build-message';
import { buildTypedResult } from './build-typed-result';
import type { Settled } from './types';

export interface QueuedWait {
  readonly actionID: string;
  readonly timeoutMs: number;
}

export async function readQueuedResult(
  registered: RegisteredTool,
  queue: Pick<ActionQueue, 'waitForOutcome'>,
  wait: QueuedWait,
): Promise<Settled> {
  const actionID = wait.actionID;

  const outcome = await queue.waitForOutcome(actionID, wait.timeoutMs).catch(() => null);

  if (outcome === null) {
    return buildMessage('queued', `queued as ${actionID}`, { isError: false, actionID });
  }

  if (outcome.outcome === 'done') {
    return buildTypedResult(registered, outcome, actionID);
  }

  // The record codec lists no cancel, so the result record keeps it under failed and the text names it.
  const recorded = outcome.outcome === 'cancelled' ? 'failed' : outcome.outcome;
  const text = `action ${actionID} ${outcome.outcome}: ${outcome.reason}`;

  // a failed action of an outside service holds the service's own words in its reason
  if (registered.definition.outsideErrors === true) {
    return buildMessage(recorded, text, {
      source: 'untrusted',
      isError: true,
      isOutside: true,
      actionID,
    });
  }

  return buildMessage(recorded, text, { source: 'untrusted', isError: false, actionID });
}
