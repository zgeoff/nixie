import type { WireEvent } from '../../system/types.ts';
import { pickField } from '../../system/utils/pick-field.ts';
import { conversationThreadID } from './constants.ts';
import type { TurnTrouble } from './types.ts';

const endingKinds: ReadonlySet<string> = new Set([
  'agent.input',
  'agent.compacted',
  'agent.renewed',
  'agent.cleared',
]);

// Whether the event may start or end a trouble of the conversation's turns, so a turn that goes well
// reads its transcript no more than once.
export function shouldReadTrouble(event: WireEvent, shown: TurnTrouble): boolean {
  if (event.subject.id !== conversationThreadID) {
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

  return (shown.hasFailedTurn || shown.failedSummaries > 0) && endingKinds.has(event.eventKind);
}
