import { writeUnknownOutcomes } from '@heynixie/actions';
import { readTestProjectionDrift } from '@heynixie/log/test-utils';
import { runRestartSweep } from '@heynixie/tasks/runner';
import type { TaskState, TasksContext } from '@heynixie/tasks/task';
import type { TestTask } from '@heynixie/tasks/test-utils';
import { createFakeClock } from '@zgeoff/testing/clock';
import { startDataLog } from './start-data-log';
import type { SpawnedNixie, SweptState } from './start-spawned-nixie';

interface OracleReport {
  readonly repeatedStepKeys: readonly string[];

  readonly repeatedActions: readonly string[];

  readonly strayCalls: readonly (string | null)[];

  // the sequence of each reply that no void names, in a step that never committed, unless the loop
  // harness kept it as it writes a kept reply, which stands whatever becomes of its step
  readonly strayReplies: readonly number[];

  readonly heldLeases: readonly string[];

  readonly unreadyTasks: readonly string[];

  readonly changedEndStates: readonly string[];

  readonly projectionDrift: readonly string[];
}

export async function runOracle(nixie: SpawnedNixie): Promise<OracleReport> {
  const testLog = await startDataLog({
    dataDir: nixie.dataDir,
    deploymentKey: nixie.deploymentKey,
    clock: createFakeClock({ startMs: nixie.harness.now() }),
  });

  const context = testLog.context;

  try {
    const sweep = await runRestartSweepChecks(context, nixie);
    const records = await nixie.readRecords();

    return {
      repeatedStepKeys: collectRepeats(
        records.filter((record) => record.kind === 'task.step_committed'),
        (record) => record.stepKey,
      ),
      repeatedActions: collectRepeats(
        records.filter((record) => record.kind === 'action.queued'),
        (record) => `${record.stepKey} ${String(record.payload['actionHash'])}`,
      ),
      strayCalls: collectStrayCalls(nixie, records),
      strayReplies: collectStrayReplies(records),
      ...sweep,
      projectionDrift: await readTestProjectionDrift(context.log),
    };
  } finally {
    await testLog.writer.stop();
  }
}

type SweepChecks = Pick<OracleReport, 'changedEndStates' | 'heldLeases' | 'unreadyTasks'>;

async function runRestartSweepChecks(
  context: TasksContext,
  nixie: SpawnedNixie,
): Promise<SweepChecks> {
  const swept = nixie.readSweptStates();

  const before = await nixie.readTasks();

  await runRestartSweep(context, {
    writeUnknownOutcomes: () => writeUnknownOutcomes(context),
    sandboxes: { removeStaleSandboxes: () => Promise.resolve() },
  });

  const states: readonly SweptState[] = [
    ...swept,
    { leases: await nixie.readLeases(), tasks: await nixie.readTasks() },
  ];

  return {
    heldLeases: states.flatMap((state, index) =>
      state.leases
        .filter((lease) => lease.holder !== null)
        .map((lease) => `${index}:${lease.kind}:${lease.workID}`),
    ),
    unreadyTasks: states.flatMap((state, index) =>
      state.tasks.filter((task) => isUnready(task)).map((task) => `${index}:${task.id}`),
    ),
    changedEndStates: collectChangedEndStates([
      ...swept.map((state) => state.tasks),
      before,
      states.at(-1)?.tasks ?? [],
    ]),
  };
}

function isUnready(task: TestTask): boolean {
  return (
    task.state === 'running' ||
    (task.state === 'waiting' && task.lastInboxSequence > task.readCursor)
  );
}

function collectChangedEndStates(reads: readonly (readonly TestTask[])[]): readonly string[] {
  const ended = new Map<string, TaskState>();
  const changed = new Set<string>();

  for (const tasks of reads) {
    for (const task of tasks) {
      const endState = ended.get(task.id);

      if (endState !== undefined && endState !== task.state) {
        changed.add(task.id);
      }

      if (endState === undefined && (task.state === 'done' || task.state === 'failed')) {
        ended.set(task.id, task.state);
      }
    }
  }

  return [...changed];
}

function collectRepeats<T>(items: readonly T[], getKey: (item: T) => unknown): readonly string[] {
  const counts = new Map<string, number>();

  for (const item of items) {
    const key = String(getKey(item));

    counts.set(key, (counts.get(key) ?? 0) + 1);
  }

  return [...counts].filter(([, count]) => count > 1).map(([key]) => key);
}

function collectStrayCalls(
  nixie: SpawnedNixie,
  records: Awaited<ReturnType<SpawnedNixie['readRecords']>>,
): readonly (string | null)[] {
  const attempts = new Map<unknown, number>();

  for (const record of records.filter((entry) => entry.kind === 'action.attempt_started')) {
    attempts.set(record.payload['actionID'], (attempts.get(record.payload['actionID']) ?? 0) + 1);
  }

  return nixie.provider.calls
    .map((call) => call.idempotencyKey)
    .filter((key) => {
      // an attempt after a refusal sends `<action ID>.<refusals>`
      const actionID = key?.replace(/\.\d+$/u, '') ?? null;
      const remaining = actionID === null ? 0 : (attempts.get(actionID) ?? 0);

      attempts.set(actionID, remaining - 1);

      return remaining <= 0;
    });
}

type OracleRecord = Awaited<ReturnType<SpawnedNixie['readRecords']>>[number];

function collectStrayReplies(records: readonly OracleRecord[]): readonly number[] {
  const voided = new Set(
    records
      .filter((record) => record.kind === 'model.reply_voided')
      .map((record) => record.payload['replySequence']),
  );

  const committedRuns = collectCommittedRuns(records);
  const runStarts = collectRunStarts(records);

  return records
    .filter((record) => {
      const runID = record.payload['runID'];

      return (
        record.kind === 'model.reply' &&
        typeof runID === 'string' &&
        !voided.has(record.sequence) &&
        !committedRuns.has(runID) &&
        !isValidKeptReply(record, records, runStarts.get(runID))
      );
    })
    .map((record) => record.sequence);
}

// The run that committed a step is the last one that started it before the commit, named like
// buildStepRunID names it.
function collectCommittedRuns(
  records: Awaited<ReturnType<SpawnedNixie['readRecords']>>,
): ReadonlySet<string> {
  const started = new Map<string, string>();
  const committed = new Set<string>();

  for (const record of records) {
    // a step start names its key in the payload, and the commit names it on the record
    const stepKey =
      record.kind === 'task.step_started' ? record.payload['stepKey'] : record.stepKey;

    if (typeof stepKey !== 'string') {
      continue;
    }

    if (record.kind === 'task.step_started') {
      started.set(stepKey, `${stepKey}@${String(record.payload['generation'])}`);
    }

    const runID = started.get(stepKey);

    if (record.kind === 'task.step_committed' && runID !== undefined) {
      committed.add(runID);
    }
  }

  return committed;
}

// Each run's ID, its step key and lease generation, with the sequence of the step start that
// began it.
function collectRunStarts(records: readonly OracleRecord[]): ReadonlyMap<string, number> {
  const starts = new Map<string, number>();

  for (const record of records.filter((entry) => entry.kind === 'task.step_started')) {
    const runID = `${String(record.payload['stepKey'])}@${String(record.payload['generation'])}`;

    starts.set(runID, record.sequence);
  }

  return starts;
}

// The loop harness writes a kept reply in one transaction with the message that answers its
// request, only while no message names that request and only behind its run's lease, which a stop
// or a close frees.
function isValidKeptReply(
  reply: OracleRecord,
  records: readonly OracleRecord[],
  runStart: number | undefined,
): boolean {
  const messageID = reply.payload['messageID'];

  const request = records.find(
    (record) =>
      record.kind === 'model.request_started' &&
      record.thread === reply.thread &&
      `loop-request-${record.sequence}` === messageID,
  );

  const message = records.find((record) => record.sequence === reply.sequence - 1);

  const replies = records.filter(
    (record) =>
      record.kind === 'model.reply' &&
      record.thread === reply.thread &&
      record.payload['messageID'] === messageID,
  );

  const isAfterEnd = records.some(
    (record) =>
      (record.kind === 'task.stopped' || record.kind === 'task.closed') &&
      record.thread === reply.thread &&
      record.sequence > (runStart ?? 0) &&
      record.sequence < reply.sequence,
  );

  return (
    reply.payload['isKept'] === true &&
    runStart !== undefined &&
    request !== undefined &&
    message?.kind === 'model.message' &&
    message.thread === reply.thread &&
    message.payload['request'] === request.sequence &&
    replies.length === 1 &&
    !isAfterEnd
  );
}
