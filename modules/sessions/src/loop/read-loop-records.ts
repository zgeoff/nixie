import type { Log, LogRecord, RecordKind } from '@heynixie/log/records';
import { readRecords } from '@heynixie/log/records';

const loopKinds: readonly RecordKind[] = [
  'model.transcript_opened',
  'model.input_added',
  'model.request_started',
  'model.message',
  'model.request_ended',
  'model.turn_ended',
  'model.session_invalidated',
  'tool_called',
  'tool_result',
  'task.step_committed',
  'task.step_interrupted',
  'task.step_errored',
  'task.failed_turn_spent',
];

const pageSize = 200;

// Reads newest first, after afterSequence, back past the newest opening and the last turn end, and
// gives the records in sequence order: the transcript, the turn, and every record since the last
// step commit. A task run with a fresh context passes its start, so it opens a transcript of its own.
export async function readLoopRecords(
  log: Pick<Log, 'deploymentKey' | 'writer'>,
  thread: string,
  afterSequence: number,
): Promise<LogRecord[]> {
  const read: LogRecord[] = [];
  const seen = { opening: false, turnEnd: false };

  for (;;) {
    const before = read.at(-1)?.sequence;

    const page = await readRecords(log, {
      afterSequence,
      ...(before === undefined ? {} : { beforeSequence: before }),
      thread,
      kinds: loopKinds,
      order: 'newest',
      limit: pageSize,
    });

    for (const entry of page) {
      read.push(entry.record);

      seen.opening ||= entry.record.kind === 'model.transcript_opened';
      seen.turnEnd ||= entry.record.kind === 'model.turn_ended';
    }

    if (page.length < pageSize || (seen.opening && seen.turnEnd)) {
      return read.toReversed();
    }
  }
}
