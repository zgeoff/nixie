import { match } from 'ts-pattern';
import type { LiveEvent } from '../../system/types.ts';
import { conversationThreadID } from './constants.ts';

// The conversation's open turn after the event, or null for none. The stream tells of a turn that is
// still open right after it opens.
export function pickOpenTurnID(current: string | null, event: LiveEvent): string | null {
  if (event.kind === 'opened') {
    return null;
  }

  if (event.kind !== 'preview' || event.preview.threadID !== conversationThreadID) {
    return current;
  }

  return match(event.preview)
    .returnType<string | null>()
    .with({ kind: 'turn-started' }, (started) => started.turnID)
    .with({ kind: 'turn-ended' }, () => null)
    .otherwise(() => current);
}
