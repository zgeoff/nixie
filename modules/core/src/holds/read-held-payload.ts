import { isDamagedRecord } from '@heynixie/events';
import { describeError } from '../describe-error.ts';
import { parseCallContext } from '../runtime/parse-call-context.ts';
import { parsePlainData } from '../runtime/parse-plain-data.ts';
import type { CallContext, EventLog, JsonValue, Sql } from '../types.ts';

export type HeldPayload =
  | {
      readonly kind: 'present';
      readonly input: JsonValue;
      readonly reason: string;
      readonly context: CallContext;
    }
  | { readonly kind: 'erased' }
  | { readonly kind: 'damaged'; readonly detail: string };

// A hold keeps its input and its reason only in the sealed core.held payload, so no table holds
// text the actor sent or the policy quoted. Damage is a value, so a caller shows it.
export function readHeldPayload(log: EventLog, sql: Sql, heldEventID: string): HeldPayload {
  let read: ReturnType<EventLog['readPayload']>;

  try {
    read = log.readPayload(sql, heldEventID);
  } catch (error) {
    if (!isDamagedRecord(error)) {
      throw error;
    }

    return { kind: 'damaged', detail: describeError(error) };
  }

  if (read.kind === 'missing') {
    return {
      kind: 'damaged',
      detail: `the core.held event ${heldEventID} is missing from the log`,
    };
  }

  if (read.kind === 'erased') {
    return { kind: 'erased' };
  }

  const reason = Object.hasOwn(read.payload, 'reason') ? read.payload['reason'] : undefined;
  const input = Object.hasOwn(read.payload, 'input') ? parsePlainData(read.payload['input']) : null;

  if (typeof reason !== 'string' || input === null || input.kind === 'invalid') {
    return { kind: 'damaged', detail: `the core.held event ${heldEventID} has no input or reason` };
  }

  // A hold written before calls had a context holds none.
  const storedContext = Object.hasOwn(read.payload, 'context') ? read.payload['context'] : {};
  const context = parseCallContext(storedContext);

  if (context.kind === 'invalid') {
    return { kind: 'damaged', detail: `the core.held event ${heldEventID} has a bad context` };
  }

  return { kind: 'present', input: input.input, reason, context: context.input };
}
