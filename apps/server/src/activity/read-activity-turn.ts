import type { Log, LogTables, RecordKind } from '@heynixie/log/records';
import { readOpenProposals } from '@heynixie/proposals';

export interface ActivityTurn {
  readonly start: number;
  readonly startedAt: number;
  readonly latest: number;
}

// A turn may span several committed steps. A stopped or abandoned turn can lack a model end.
const boundaries: readonly RecordKind[] = [
  'model.turn_ended',
  'task.step_interrupted',
  'task.step_errored',
  'task.interrupted',
  'task.stopped',
  'task.paused',
  'task.pause_requested',
  'task.closed',
  'task.run_ended',
  'task.run_opened',
  'task.lease_expired',
  'task.limit_reached',
  'model.session_invalidated',
];

// Read only sequence numbers and times until a viewer actually needs a new line.
export async function readActivityTurn(log: Log, thread: string): Promise<ActivityTurn | null> {
  const db = log.writer.db.$extendTables<LogTables>();
  const records = db.selectFrom('records').where('thread', '=', thread);

  const last = await records
    .select(['sequence', 'kind'])
    .where('kind', 'in', [...boundaries, 'tool_called', 'tool_result'])
    .orderBy('sequence', 'desc')
    .executeTakeFirst();

  if (last?.kind !== 'tool_called' && last?.kind !== 'tool_result') {
    return null;
  }

  const boundary = await records
    .select('sequence')
    .where('kind', 'in', boundaries)
    .orderBy('sequence', 'desc')
    .executeTakeFirst();

  const first = await records
    .select(['sequence', 'recorded_at'])
    .where('kind', '=', 'task.step_started')
    .where('sequence', '>', boundary?.sequence ?? 0)
    .where('sequence', '<', last.sequence)
    .orderBy('sequence')
    .executeTakeFirst();

  if (first === undefined) {
    return null;
  }

  // A forget can cover a whole step and can be filed outside the thread. Stay quiet for
  // the rest of that turn rather than retaining a copy of the affected sequences.
  const erased = await db
    .selectFrom('records')
    .select('sequence')
    .where('sequence', '>', first.sequence)
    .where('kind', 'in', ['erasure.started', 'record.forget_started'])
    .executeTakeFirst();

  if (erased !== undefined) {
    return null;
  }

  const open = await readOpenProposals(log.writer.db, log.writer.clock.now());

  if (open.some((proposal) => proposal.thread === thread || proposal.taskID === thread)) {
    return null;
  }

  return { start: first.sequence, startedAt: first.recorded_at, latest: last.sequence };
}
