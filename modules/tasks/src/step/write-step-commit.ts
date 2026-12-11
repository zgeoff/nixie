import { DatabaseError, createShortID } from '@heynixie/db/database';
import type { RecordInput } from '@heynixie/log/records';
import { withWriteTransaction, writeRecordsInTransaction } from '@heynixie/log/records';
import type { Transaction } from 'kysely';
import invariant from 'tiny-invariant';
import { match } from 'ts-pattern';
import { requireLease } from '../lease/require-lease';
import { waitAtFaultPoint } from '../lease/wait-at-fault-point';
import { probePauseRequested } from '../pause/probe-pause-requested';
import { readOpenRun } from '../run/read-open-run';
import type { RunEndCause } from '../run/run-end-cause';
import { taskRunReportRequestedCodec } from '../run/task-run-report-requested-codec';
import type { TaskRun } from '../run/types';
import { withRunEndSettled } from '../run/with-run-end-settled';
import { writeRunEndInTransaction } from '../run/write-run-end-in-transaction';
import { taskMessageRefusedCodec } from '../task/codec/task-message-refused-codec';
import { taskWaitOpenedCodec } from '../task/codec/task-wait-opened-codec';
import { writeTaskMessageInTransaction } from '../task/projection/write-task-message';
import { readTaskMark } from '../task/read-task-mark';
import { buildPausedRecord } from '../task/record/build-paused-record';
import { probeOpenWait } from '../task/wait/probe-open-wait';
import { writeTaskCloseInTransaction } from '../task/write-task-close-in-transaction';
import type {
  ResumeState,
  StepEndingHold,
  StepResult,
  TaskClaim,
  TaskState,
  TasksContext,
  TasksTables,
} from '../types';
import { resetLease } from '../utils/reset-lease';
import { taskStepCommittedCodec } from '../utils/task-step-committed-codec';
import { collectWaitProposalIDs } from './collect-wait-proposal-ids';
import { probeWaitWake } from './probe-wait-wake';
import { readStepCursor } from './read-step-cursor';
import { readStepMessaging } from './read-step-messaging';
import { StepAlreadyCommittedError } from './step-already-committed-error';
import { writeHeldInTransaction } from './write-held-in-transaction';

export interface StepCommitOptions {
  readonly signal?: AbortSignal;
  readonly hold?: StepEndingHold;
}

// A commit that ends the task run waits for the gateway's answer to the end read of each of its
// sandboxes, and the signal ends that wait. When the step's hold gives true, the step ends held and
// nothing of its result commits.
export function writeStepCommit(
  context: TasksContext,
  claim: TaskClaim,
  stepResult: StepResult,
  options: StepCommitOptions = {},
): Promise<void> {
  const signal = options.signal;

  return withRunEndSettled(context, () => commitStep(context, claim, stepResult, options.hold), {
    lease: claim.lease,
    ...(signal === undefined ? {} : { signal }),
  });
}

async function commitStep(
  context: TasksContext,
  claim: TaskClaim,
  stepResult: StepResult,
  hold: StepEndingHold | undefined,
): Promise<void> {
  const taskID = claim.lease.workID;
  const faultContext = { kind: 'task', id: taskID } as const;

  requireStepResult(stepResult);

  if (NIXIE_TEST_BUILD) {
    await waitAtFaultPoint('step.commit.before', faultContext);
  }

  const messaging =
    (stepResult.messages ?? []).length === 0 ? null : await readStepMessaging(context);

  await withWriteTransaction(context.log.writer, async (tx) => {
    await requireLease(tx, claim.lease, context.clock.now());

    if ((await hold?.(tx)) === true) {
      await writeHeldInTransaction(tx, context, claim);

      return;
    }

    const resolved = await stepResult.resolveInCommit?.(tx);

    const result = resolved ?? stepResult;
    const messages = result.messages ?? [];

    requireStepResult(result);

    const cursor = await readStepCursor(tx, taskID, result.acknowledged);
    const run = await readOpenRun(tx, taskID);

    const hasReport = run !== null && (run.reportID !== null || result.run?.report !== undefined);

    // A turn that goes on keeps its task run open past its report, until the turn ends or a limit
    // stops it.
    const isReportEnd =
      hasReport && (result.isTurnOpen !== true || result.run?.limit !== undefined);

    // A started task that reported waits for its starter's next message, and is never done, unless
    // its runner says that the task is over. A limit that a report ends at keeps no work for a raise,
    // and holds the task whatever settled while the step ran, so no fresh task run opens on it.
    const reportedNext = pickReportedNext(result, hasReport, isReportEnd);

    const isDefinitionTask = await probeDefinitionTask(tx, taskID);

    const waitProposalIDs = collectWaitProposalIDs(taskID, result);

    const nextState = pickNextState(reportedNext, {
      hasUnread: cursor.hasUnread,
      isDefinitionTask,
      isWaitWaking: await probeWaitWake(tx, {
        taskID,
        proposalIDs: waitProposalIDs,
        stepKey: claim.stepKey,
        acknowledged: result.acknowledged,
      }),
    });

    const isPauseRequested = await probePauseRequested(tx, taskID);

    const resumeState = pickPausedResume(nextState, isPauseRequested);

    await queueStepActions(tx, context, claim, result);

    await writeRecordsInTransaction(tx, context.log, [
      ...result.records.map((record) => ({ ...record, thread: taskID })),
      ...buildReportRequest(context, claim, run, result),
      ...buildStepWaits(context, taskID, waitProposalIDs),
      {
        kind: 'task.step_committed',
        definitions: context.definitions(),
        thread: taskID,
        stepKey: claim.stepKey,
        payload: taskStepCommittedCodec.encode({
          taskID,
          nextState,
          readCursor: cursor.readCursor,
          sessionBoundary: result.sessionBoundary ?? null,
          timers: (result.timers ?? []).map((timer) => ({
            timerID: crypto.randomUUID(),
            dueAt: timer.dueAt,
          })),
        }),
      },
      ...(resumeState === null
        ? []
        : [buildPausedRecord(taskID, resumeState, context.definitions())]),
    ]);

    for (const message of messages) {
      invariant(messaging, 'a step that sends messages has read its receivers');

      const sent = await writeTaskMessageInTransaction(
        tx,
        context,
        { ...message, from: taskID },
        { messaging, senderHop: message.senderHop ?? claim.wake.hop, stepKey: claim.stepKey },
      );

      if (sent.status === 'refused') {
        await writeRecordsInTransaction(tx, context.log, [
          {
            kind: taskMessageRefusedCodec.kind,
            definitions: context.definitions(),
            thread: taskID,
            payload: taskMessageRefusedCodec.encode({
              from: taskID,
              to: message.to,
              kind: message.kind,
              stepKey: claim.stepKey,
              refusal: sent.refusal,
            }),
          },
        ]);
      }
    }

    const hasOpenWait = await probeOpenWait(tx, taskID);

    const ending = await writeRunEndInTransaction(tx, context, {
      taskID,
      trigger: {
        kind: 'step',
        hasReport: isReportEnd,
        limit: result.run?.limit ?? null,
        isDone: result.next === 'done',
        activity: result.run?.activity ?? 'worked',
        isFirstStep: run?.opened.openedByStep === claim.stepKey,
        hasWork: nextState === 'ready' || hasOpenWait,

        // a started task is always wakeable, and a definition's task is wakeable when its pinned
        // version declares it
        isWakeable: await probeRunWakeable(tx, context, run, isDefinitionTask),
      },
      endedBy: `step:${claim.stepKey}`,
      stepKey: claim.stepKey,
    });

    const mark = ending === null ? null : await readTaskMark(tx, taskID);

    if (
      ending !== null &&
      isDisposableEnd(ending.cause) &&
      nextState === 'waiting' &&
      !cursor.hasUnreadInput &&
      resumeState === null &&
      !hasOpenWait &&
      mark?.disposable === true
    ) {
      await writeTaskCloseInTransaction(tx, context, {
        taskID,
        stepKey: claim.stepKey,
        closedBy: 'disposable',
        endedBy: `step:${claim.stepKey}`,
        closer: null,
      });
    }

    await resetLease(tx, claim.lease);
  }).catch((error: unknown) => {
    throw isStepKeyConflict(error) ? new StepAlreadyCommittedError(claim.stepKey) : error;
  });

  if (NIXIE_TEST_BUILD) {
    await waitAtFaultPoint('step.commit.after', faultContext);
  }
}

function requireStepResult(result: StepResult): void {
  const keyed = result.records.find((record) => record.stepKey !== undefined);
  const timer = result.timers?.find((candidate) => !Number.isFinite(candidate.dueAt));

  if (keyed !== undefined) {
    throw new Error(`a step's ${keyed.kind} record carries a step key; only its commit does`);
  }

  if (timer !== undefined) {
    throw new Error(`a step's timer is due at ${timer.dueAt}, which is no time`);
  }
}

function pickReportedNext(
  result: StepResult,
  hasReport: boolean,
  isReportEnd: boolean,
): StepResult['next'] {
  if (isReportEnd && result.next === 'continue' && result.run?.limit !== undefined) {
    return 'hold';
  }

  return hasReport && result.next === 'done' && result.isFinal !== true ? 'wait' : result.next;
}

async function probeDefinitionTask(tx: Transaction<unknown>, taskID: string): Promise<boolean> {
  const row = await tx
    .$extendTables<TasksTables>()
    .selectFrom('tasks')
    .select('definition_id')
    .where('task_id', '=', taskID)
    .executeTakeFirst();

  return row?.definition_id !== null && row?.definition_id !== undefined;
}

interface NextStateFacts {
  readonly hasUnread: boolean;

  // a definition's task never ends: it waits where a started task is done
  readonly isDefinitionTask: boolean;

  // true when a wait closed in a way that wakes the task, and no read of the step took it in
  readonly isWaitWaking: boolean;
}

function pickNextState(next: StepResult['next'], facts: NextStateFacts): TaskState {
  return match(next)
    .with('continue', () => 'ready' as const)
    .with('hold', () => 'waiting' as const)
    .with('wait', () => (facts.hasUnread || facts.isWaitWaking ? 'ready' : 'waiting'))
    .with('done', () => {
      if (facts.hasUnread) {
        return 'ready' as const;
      }

      return facts.isDefinitionTask ? ('waiting' as const) : ('done' as const);
    })
    .exhaustive();
}

function pickPausedResume(nextState: TaskState, isPauseRequested: boolean): ResumeState | null {
  if (!isPauseRequested) {
    return null;
  }

  return nextState === 'ready' || nextState === 'waiting' ? nextState : null;
}

async function queueStepActions(
  tx: Transaction<unknown>,
  context: TasksContext,
  claim: TaskClaim,
  result: StepResult,
): Promise<void> {
  const actions = result.actions ?? [];

  if (actions.length === 0) {
    return;
  }

  invariant(context.queueRunnerActions, 'a step that queues actions needs the actions queue');

  await context.queueRunnerActions(tx, {
    taskID: claim.lease.workID,
    stepKey: claim.stepKey,
    actions,
  });
}

function buildReportRequest(
  context: TasksContext,
  claim: TaskClaim,
  run: TaskRun | null,
  result: StepResult,
): readonly RecordInput[] {
  const report = result.run?.report;

  if (run === null || run.reportID !== null || report === undefined) {
    return [];
  }

  return [
    {
      kind: taskRunReportRequestedCodec.kind,
      definitions: context.definitions(),
      thread: run.taskID,
      payload: taskRunReportRequestedCodec.encode({
        taskID: run.taskID,
        runID: run.runID,
        stepKey: claim.stepKey,
        reportID: createShortID(),
        ...(report.outside === true ? { outside: true } : {}),
      }),
      erasable: {
        summary: report.summary,
        ...(report.fields === undefined ? {} : { fields: report.fields }),
      },
    },
  ];
}

// One wait per proposal that the step lists, and none for a proposal it lists again. They come
// before the commit record, so a step that ends the task releases them in the same commit.
function buildStepWaits(
  context: TasksContext,
  taskID: string,
  proposalIDs: readonly string[],
): readonly RecordInput[] {
  return proposalIDs.map((proposalID) => ({
    kind: taskWaitOpenedCodec.kind,
    definitions: context.definitions(),
    thread: taskID,
    payload: taskWaitOpenedCodec.encode({ waitID: crypto.randomUUID(), taskID, proposalID }),
  }));
}

async function probeRunWakeable(
  tx: Transaction<unknown>,
  context: TasksContext,
  run: TaskRun | null,
  isDefinitionTask: boolean,
): Promise<boolean> {
  if (!isDefinitionTask) {
    return true;
  }

  const hash = run?.opened.definitionHash ?? null;

  if (run === null || hash === null) {
    return false;
  }

  const policy = await context.readDefinitionRunPolicy(tx, run.taskID, hash);

  return policy?.wakeable ?? false;
}

// A limit end pauses the task so the owner can raise the limit, so only these causes close it.
function isDisposableEnd(cause: RunEndCause): boolean {
  return cause === 'reported' || cause === 'no_report' || cause === 'no_work';
}

function isStepKeyConflict(error: unknown): boolean {
  return (
    error instanceof DatabaseError &&
    error.code === 'SQLITE_CONSTRAINT_UNIQUE' &&
    error.message.includes('records.step_key')
  );
}
