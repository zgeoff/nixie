import type { JSONObject } from '@heynixie/log/records';
import type { ActionQueue, RegisteredTool } from '../types';
import { buildMessage } from './build-message';
import { buildTypedResult } from './build-typed-result';
import type { Settled } from './types';

export interface QueuedWait {
  readonly actionID: string;
  readonly timeoutMs: number;
  readonly isRecovery?: true;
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
    const result =
      wait.isRecovery === true ? pickRecoveredResult(registered, outcome.result) : outcome.result;

    return buildTypedResult(registered, { ...outcome, result }, actionID, true);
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

// A completed action can outlive the tool version that wrote its result. For a closed result,
// keep the fields the current tool declares. The typed result still checks every value it returns.
function pickRecoveredResult(registered: RegisteredTool, result: JSONObject): JSONObject {
  const output = registered.definition.output;
  const fields = output['properties'];

  if (
    registered.definition.pinHash !== undefined ||
    output['additionalProperties'] !== false ||
    output['patternProperties'] !== undefined ||
    typeof fields !== 'object' ||
    fields === null ||
    Array.isArray(fields)
  ) {
    return result;
  }

  return Object.fromEntries(Object.entries(result).filter(([key]) => Object.hasOwn(fields, key)));
}
