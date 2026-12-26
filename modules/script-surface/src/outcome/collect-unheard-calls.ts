import type { EndedAction, SubjectRef } from '@heynixie/kernel';
import { match } from 'ts-pattern';

// An action of a script that ended before the script heard of it.
export interface UnheardCall {
  readonly operation: string;

  // What the script would have heard: done, sent, or the kind of the error.
  readonly kind: string;
  readonly why?: string;
  readonly actionID: string;
  readonly sources: readonly SubjectRef[];
}

// The actions that ended and that no replay heard of. One that a stop revoked never ran, so it is left
// out.
export function collectUnheardCalls(
  ended: readonly EndedAction[],
  heardIDs: ReadonlySet<string>,
): readonly UnheardCall[] {
  return ended
    .filter((action) => action.state !== 'revoked' && !heardIDs.has(action.id))
    .map((action) => toUnheardCall(action));
}

const UNSURE =
  'the script stopped before it heard more, and part of this may have happened. Check before you do it again';

function toUnheardCall(action: EndedAction): UnheardCall {
  const kind = pickKind(action);

  // A send that was called off may have gone out in an earlier try.
  const isUnsure = kind === 'failed' || kind === 'unknown' || action.sendState === 'abandoned';

  return {
    operation: action.operation,
    kind,
    ...(isUnsure ? { why: UNSURE } : {}),
    actionID: action.id,
    sources: [],
  };
}

function pickKind(action: EndedAction): string {
  if (action.state !== 'sent') {
    return action.state;
  }

  return match(action.sendState)
    .with('failed', () => 'failed')
    .with('abandoned', () => 'withdrawn')
    .with('unknown', () => 'unknown')
    .with('done', 'queued', 'waiting-answer', 'attempting', 'working', null, () => 'sent')
    .exhaustive();
}
