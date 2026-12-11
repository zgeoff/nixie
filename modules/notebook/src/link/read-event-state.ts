import type { Log, RecordKind } from '@heynixie/log/records';
import { readRecords } from '@heynixie/log/records';

// The records a note links to as events: a message or a tool result, as log.read lists them.
export const linkableEventKinds: readonly RecordKind[] = [
  'owner_message',
  'model.reply',
  'tool_result',
  'task_message',
];

export type EventState = 'live' | 'gone' | 'absent';

// An event is absent when the log holds no such record, and gone when a record forget or a reset
// of the conversation erased what it held.
export async function readEventState(
  log: Pick<Log, 'deploymentKey' | 'writer'>,
  sequence: number,
): Promise<EventState> {
  const [entry] = await readRecords(log, {
    afterSequence: sequence - 1,
    beforeSequence: sequence + 1,
    kinds: linkableEventKinds,
    limit: 1,
  });

  if (entry === undefined) {
    return 'absent';
  }

  return entry.record.erasable.status === 'shredded' ? 'gone' : 'live';
}
