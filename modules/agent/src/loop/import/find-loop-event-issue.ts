import { UnreadableEventError } from '@heynixie/kernel';
import type { JsonObject } from '@heynixie/kernel';
import { parseLoopClear } from '../state/parse-loop-clear.ts';
import { isWordedKind } from '../turn/is-worded-kind.ts';
import { parseLoopPayload } from '../turn/parse-loop-payload.ts';

interface ImportedLoopEvent {
  readonly kind: string;
  readonly atMs: number;
  readonly clear: JsonObject;

  // null when the payload is erased or would not open.
  readonly payload: JsonObject | null;
}

// Why the agent can't read an event that an import wrote, or null when it can.
export function findLoopEventIssue(event: ImportedLoopEvent): string | null {
  try {
    parseLoopClear(event);

    if (event.payload !== null && isWordedKind(event.kind)) {
      parseLoopPayload(event.kind, event.payload);
    }

    return null;
  } catch (error) {
    if (error instanceof UnreadableEventError) {
      return error.message;
    }

    throw error;
  }
}
