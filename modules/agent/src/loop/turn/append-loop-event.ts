import type { EventEnvelope, JsonObject, SubjectRef, WriteTx } from '@heynixie/kernel';
import { AGENT_THREAD_TYPE } from '../../constants.ts';
import type { LoopScope } from '../types.ts';

export interface EventParts {
  readonly clear: JsonObject;
  readonly payload: JsonObject;

  readonly copies?: readonly SubjectRef[];
  readonly references?: readonly { readonly role: string; readonly target: SubjectRef }[];
}

export function appendLoopEvent(
  tx: WriteTx<LoopScope>,
  threadID: string,
  kind: `agent.${string}`,
  parts: EventParts,
): Promise<EventEnvelope> {
  return tx.append({
    kind,
    subject: { type: AGENT_THREAD_TYPE, id: threadID },
    clear: parts.clear,
    payload: parts.payload,

    references: parts.references ?? [],
  });
}
