import type { Clock } from '@heynixie/clock';
import type { RecordWake } from '@heynixie/log/records';
import { readRecords, startRecordWake, subscribeToCommits } from '@heynixie/log/records';
import type { TasksContext } from '@heynixie/tasks/task';
import type { ActionRow, ActionsTables, ModelView } from '../types';
import { buildCancelledCheck } from './build-cancelled-check';
import { buildModelView } from './build-model-view';
import { readOutcomeImages } from './read-outcome-images';

export interface WaitForActionOutcomeOptions {
  readonly signal?: AbortSignal;
  readonly timeoutMs?: number;
  readonly ownerName: string;
}

const DEFAULT_TIMEOUT_MS = 10_000;

export async function waitForActionOutcome(
  context: TasksContext,
  actionID: string,
  options: WaitForActionOutcomeOptions,
): Promise<ModelView> {
  const deadline = context.clock.now() + (options.timeoutMs ?? DEFAULT_TIMEOUT_MS);

  const wake = startRecordWake({
    ...(options.signal === undefined ? {} : { signal: options.signal }),
    subscribeToChanges: (onChange) => subscribeToCommits(context.log.writer, onChange),
  });

  try {
    const row = await waitForSettledRow(context, {
      actionID,
      deadline,
      wake,
      signal: options.signal,
    });

    return await readModelView(context, row, options.ownerName);
  } finally {
    wake.stop();
  }
}

type SettledRow = Pick<ActionRow, 'action_id' | 'outcome_sequence' | 'reason' | 'status'> & {
  readonly isCancelled: boolean;
};

interface SettledWait {
  readonly signal: AbortSignal | undefined;
  readonly actionID: string;
  readonly deadline: number;
  readonly wake: RecordWake;
}

async function waitForSettledRow(context: TasksContext, wait: SettledWait): Promise<SettledRow> {
  const db = context.log.writer.db.$extendTables<ActionsTables>();

  for (;;) {
    wait.wake.reset();

    const { is_cancelled: isCancelled, ...action } = await db
      .selectFrom('actions')
      .select(['action_id', 'status', 'reason', 'outcome_sequence'])
      .select((eb) => buildCancelledCheck(eb).as('is_cancelled'))
      .where('action_id', '=', wait.actionID)
      .executeTakeFirstOrThrow();

    const row = { ...action, isCancelled: isCancelled === 1 || isCancelled === true };
    const remainingMs = wait.deadline - context.clock.now();
    const isReconciling = row.status === 'unknown' && row.outcome_sequence === null;

    if (
      (row.status !== 'pending' && !isReconciling) ||
      row.isCancelled ||
      remainingMs <= 0 ||
      wait.signal?.aborted === true
    ) {
      return row;
    }

    await waitForCommit(wait.wake, { clock: context.clock, timeoutMs: remainingMs });
  }
}

interface CommitWait {
  readonly clock: Clock;
  readonly timeoutMs: number;
}

async function waitForCommit(wake: RecordWake, wait: CommitWait): Promise<void> {
  const timer = new AbortController();

  try {
    await Promise.race([wake.wait(), wait.clock.sleep(wait.timeoutMs, timer.signal)]);
  } finally {
    timer.abort();
  }
}

async function readModelView(
  context: TasksContext,
  row: SettledRow,
  ownerName: string,
): Promise<ModelView> {
  const sequence = row.outcome_sequence;

  const [entry] =
    sequence === null
      ? []
      : await readRecords(context.log, { afterSequence: sequence - 1, limit: 1 });

  const record = entry?.record ?? null;
  const images = record === null ? [] : await readOutcomeImages(context.log, record);

  return buildModelView(row, record, { ownerName, images });
}
