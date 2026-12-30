import { CONVERSATION_THREAD_ID } from '../../system/timeline/constants.ts';
import type { InboxID, WireEvent } from '../../system/types.ts';
import { pickField } from '../../system/utils/pick-field.ts';
import type { TurnTrouble } from './types.ts';

const endingKinds: ReadonlySet<string> = new Set([
  'agent.input',
  'agent.compacted',
  'agent.renewed',
]);

// Whether the event may start or end a trouble of the conversation's turns, so a turn that goes well
// reads its transcript no more than once. A fresh start counts while nothing shows too, because a read
// on its way may bring a failure from before it.
export function shouldReadTrouble(
  event: WireEvent,
  shown: TurnTrouble,
  threadID: InboxID = CONVERSATION_THREAD_ID,
): boolean {
  if (event.subject.id !== threadID) {
    return false;
  }

  const isFailure = pickField(event.clear, 'outcome') === 'failed';
  const isSummary = pickField(event.clear, 'purpose') === 'compaction';

  if (event.eventKind === 'agent.turn-ended') {
    return isFailure;
  }

  if (event.eventKind === 'agent.request-ended') {
    return isFailure && isSummary;
  }

  if (event.eventKind === 'agent.cleared') {
    return pickField(event.clear, 'reason') === 'fresh';
  }

  return (
    (shown.failedTurnEventID !== null || shown.failedSummaries > 0) &&
    endingKinds.has(event.eventKind)
  );
}
