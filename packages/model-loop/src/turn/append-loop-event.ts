import type { JsonObject, Ref, WriteTx } from '@heynixie/core';
import { THREAD_SUBJECT_TYPE } from '../constants.ts';

export interface EventParts {
  readonly open: JsonObject;
  readonly payload: JsonObject;
  readonly references?: readonly { readonly role: string; readonly target: Ref }[];
}

export function appendLoopEvent(
  tx: WriteTx,
  threadID: string,
  kind: string,
  parts: EventParts,
): void {
  tx.append({
    kind,
    subject: { type: THREAD_SUBJECT_TYPE, id: threadID },
    open: parts.open,
    payload: parts.payload,
    references: parts.references ?? [],
  });
}
