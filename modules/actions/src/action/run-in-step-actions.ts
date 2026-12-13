import type { JSONObject, WriteTransaction } from '@heynixie/log/records';
import { withWriteTransaction } from '@heynixie/log/records';
import type { ProposalConfig } from '@heynixie/proposals';
import type { Lease } from '@heynixie/tasks/runner';
import { requireLease, waitAtFaultPoint } from '@heynixie/tasks/runner';
import type { TasksContext } from '@heynixie/tasks/task';
import type { ApprovedCallRequest, ApprovedReply, ApprovedRun } from '@heynixie/tools/run';
import type { ActionRow, ActionsTables, AdmitTool, OutcomeReason } from '../types';
import type { AttemptCheck } from './attempt-check';
import { buildCancelledCheck } from './build-cancelled-check';
import { buildHeldCheck } from './build-held-check';
import { buildUnknownRecords } from './build-unknown-records';
import type { Attempt, Settlement } from './leased-records';
import { buildOutcomeRecord, readQueuedCall, writeLeasedRecords } from './leased-records';
import { pickCallVersion } from './pick-call-version';
import { readAttemptStep } from './read-attempt-step';
import { isPastDeadline, writeAttemptStarted } from './write-attempt-started';
import { writeRefusalInTransaction } from './write-refusal-in-transaction';

export interface InStepActionsOptions {
  // Decides the call again before it runs, as an attempt of the action runner does. With none,
  // every call goes ahead.
  readonly checkAttempt?: AttemptCheck;

  // Runs the approved call with the tool run of the step that calls this.
  readonly runCall: (request: ApprovedCallRequest) => Promise<ApprovedRun>;

  // The tool name prefixes whose actions wait, as a claim reads them: a held action stays pending.
  readonly readHeldToolPrefixes?: () => readonly string[];

  // admits each call past a hold, as its attempt's start ends
  readonly admitTool?: AdmitTool;

  // the lapse of each family, which a proposal that holds an action takes
  readonly proposalConfig?: ProposalConfig | undefined;

  // The step's own check, in each transaction that starts or refuses an attempt, after the lease
  // check. A step that a forget cut starts no attempt, and the next step runs the action.
  readonly requireUncut?: ((tx: WriteTransaction) => Promise<void>) | undefined;
}

// An action the step settled: the outcome record it wrote, and what its call returned, which no
// record keeps in full. A call that did not run returned nothing.
export interface InStepSettled {
  readonly actionID: string;
  readonly outcomeSequence: number;
  readonly reply: ApprovedReply | null;
}

// Runs each approved call of the task that its step runs, in the order they were queued, under the
// step's lease, which stays with the step. An action starts its attempt in its own transaction
// before the call runs, so an attempt that a crash left open settles unknown and never reruns.
export async function runInStepActions(
  context: TasksContext,
  lease: Lease,
  options: InStepActionsOptions,
): Promise<readonly InStepSettled[]> {
  const rows = await readInStepActions(
    context,
    lease.workID,
    options.readHeldToolPrefixes?.() ?? [],
  );

  const settled: InStepSettled[] = [];

  for (const action of rows) {
    const result = await runInStepAction(context, { lease, action }, options);

    if (result !== null) {
      settled.push(result);
    }
  }

  return settled;
}

// Whether the task holds an approved call that its next step has to run. A held action waits for
// its proposal, a cancelled one never runs, and an unknown one waits for the owner.
export async function probeInStepActionPending(
  context: Pick<TasksContext, 'log'>,
  taskID: string,
  readHeldToolPrefixes?: () => readonly string[],
): Promise<boolean> {
  const rows = await readInStepActions(context, taskID, readHeldToolPrefixes?.() ?? []);

  return rows.length > 0;
}

function readInStepActions(
  context: Pick<TasksContext, 'log'>,
  taskID: string,
  heldPrefixes: readonly string[],
): Promise<readonly ActionRow[]> {
  return context.log.writer.db
    .$extendTables<ActionsTables>()
    .selectFrom('actions')
    .innerJoin('tasks', 'tasks.task_id', 'actions.task_id')
    .selectAll('actions')
    .where('actions.task_id', '=', taskID)
    .where('actions.runs_in_step', '=', 1)
    .where('actions.status', '=', 'pending')
    .where('actions.held_by_proposal_id', 'is', null)
    .where('actions.is_tap_held', '=', 0)
    .where((eb) =>
      eb.and(heldPrefixes.map((prefix) => eb('actions.tool', 'not like', `${prefix}%`))),
    )
    .where((eb) => eb.not(buildCancelledCheck(eb)))
    .where((eb) => eb.not(buildHeldCheck(eb)))
    .orderBy('actions.queued_sequence')
    .execute();
}

type Claimed = Omit<Attempt, 'attempt'>;

interface UnstartedFailure {
  readonly reason: OutcomeReason;
  readonly details: JSONObject;
}

const deadlineFailure: UnstartedFailure = {
  reason: 'deadline_passed',
  details: { message: 'the action passed its deadline' },
};

async function runInStepAction(
  context: TasksContext,
  claimed: Claimed,
  options: InStepActionsOptions,
): Promise<InStepSettled | null> {
  const action = claimed.action;

  // each settlement before an attempt starts checks the step's cut, so a cut step writes no action
  // record and the next step settles the action
  const requireUncut = options.requireUncut;

  if (action.attempt_open === 1) {
    return writeUnknown(context, claimed, requireUncut);
  }

  const attempt = { ...claimed, attempt: action.attempt_count + 1 };

  const queued = await readQueuedCall(context, action);

  if (queued === null || action.call_sequence === null) {
    return writeUnstartedFailure(
      context,
      attempt,
      { reason: 'arguments_unreadable', details: {} },
      requireUncut,
    );
  }

  if (isPastDeadline(action, context.clock.now())) {
    return writeUnstartedFailure(context, attempt, deadlineFailure, requireUncut);
  }

  const step = await readAttemptStep(options.checkAttempt, {
    action,
    arguments: queued.arguments,
    version: pickCallVersion(queued),
  });

  if (step.kind !== 'go') {
    const [sequence] = await withWriteTransaction(context.log.writer, async (tx) => {
      await requireLease(tx, attempt.lease, context.clock.now());

      await options.requireUncut?.(tx);

      return writeRefusalInTransaction(tx, context, {
        attempt,
        step,
        proposalConfig: options.proposalConfig,
      });
    });

    if (NIXIE_TEST_BUILD) {
      await waitAtFaultPoint('policy.recheck.after', { kind: 'action', id: action.action_id });
    }

    return step.kind === 'deny' && sequence !== undefined
      ? { actionID: action.action_id, outcomeSequence: sequence, reply: null }
      : null;
  }

  const start = await writeAttemptStarted(context, attempt, {
    resetWhenBarred: false,
    readHeldToolPrefixes: options.readHeldToolPrefixes,
    admitTool: options.admitTool,
    requireUncut: options.requireUncut,
  });

  if (start.kind === 'past_deadline') {
    return writeUnstartedFailure(context, attempt, deadlineFailure, requireUncut);
  }

  if (start.kind === 'barred') {
    return null;
  }

  const request = {
    actionID: action.action_id,
    tool: action.tool,
    input: queued.arguments,
    callSequence: action.call_sequence,
    actionHash: action.action_hash,
  };

  const run = await start.admission
    .run(() => options.runCall(request))
    .finally(start.admission.release);

  if (NIXIE_TEST_BUILD) {
    await waitAtFaultPoint('attempt.result.before', { kind: 'action', id: action.action_id });
  }

  return writeRunOutcome(context, attempt, run, request);
}

type StepCutCheck = (tx: WriteTransaction) => Promise<void>;

// An attempt with no result may have run the call, so the owner decides: the call never reruns on
// its own.
async function writeUnknown(
  context: TasksContext,
  claimed: Claimed,
  requireUncut: StepCutCheck | undefined,
): Promise<InStepSettled | null> {
  const action = claimed.action;

  const records = buildUnknownRecords(context, {
    action,
    attempt: action.attempt_count,
    reason: 'attempt_without_result',
    details: {},
    connector: undefined,
    now: context.clock.now(),
  });

  const sequences = await writeLeasedRecords(context, claimed.lease, {
    records,
    reset: false,
    requireUncut,
  });

  const sequence = sequences.at(-1);

  return sequence === undefined
    ? null
    : { actionID: action.action_id, outcomeSequence: sequence, reply: null };
}

async function writeUnstartedFailure(
  context: TasksContext,
  attempt: Attempt,
  failure: UnstartedFailure,
  requireUncut: StepCutCheck | undefined,
): Promise<InStepSettled | null> {
  const [sequence] = await writeLeasedRecords(context, attempt.lease, {
    records: [
      buildOutcomeRecord(context, attempt, {
        outcome: { status: 'failed', reason: failure.reason },
        details: failure.details,
      }),
    ],
    reset: false,
    requireUncut,
  });

  if (NIXIE_TEST_BUILD) {
    await waitAtFaultPoint('attempt.result.after', {
      kind: 'action',
      id: attempt.action.action_id,
    });
  }

  return sequence === undefined
    ? null
    : { actionID: attempt.action.action_id, outcomeSequence: sequence, reply: null };
}

function writeRunOutcome(
  context: TasksContext,
  attempt: Attempt,
  run: ApprovedRun,
  request: ApprovedCallRequest,
): Promise<InStepSettled | null> {
  if (run.status === 'done') {
    return writeSettlement(
      context,
      attempt,
      {
        outcome: { status: 'done' },
        resultSequence: run.resultSequence,

        // The spawn sends its own outcome. A join has no spawn, so report it here.
        ...(request.tool === 'coding.start' && request.input['repo'] !== undefined
          ? { isIntermediate: true as const }
          : {}),
      },
      { result: run.result, images: run.images },
    );
  }

  // the model still reads the refusal's own result, which says what it needs to retry
  if (run.status === 'refused') {
    return writeSettlement(
      context,
      attempt,
      {
        outcome: { status: 'failed', reason: 'refused' },
        resultSequence: run.resultSequence,
        details: { message: `the tool refused the call: ${run.code}` },
      },
      { result: run.result, images: run.images },
    );
  }

  if (run.status === 'failed') {
    return writeSettlement(
      context,
      attempt,
      { outcome: { status: 'failed', reason: 'refused' }, resultSequence: run.resultSequence },
      null,
    );
  }

  const reason = run.status === 'unavailable' ? 'unknown_tool' : 'arguments_unreadable';

  return writeFailure(context, attempt, reason, {});
}

// An attempt that ran stores its result with no check of the step's cut.
async function writeSettlement(
  context: TasksContext,
  attempt: Attempt,
  settlement: Settlement,
  reply: ApprovedReply | null,
): Promise<InStepSettled | null> {
  const [sequence] = await writeLeasedRecords(context, attempt.lease, {
    records: [buildOutcomeRecord(context, attempt, settlement)],
    reset: false,
  });

  if (NIXIE_TEST_BUILD) {
    await waitAtFaultPoint('attempt.result.after', {
      kind: 'action',
      id: attempt.action.action_id,
    });
  }

  return sequence === undefined
    ? null
    : { actionID: attempt.action.action_id, outcomeSequence: sequence, reply };
}

function writeFailure(
  context: TasksContext,
  attempt: Attempt,
  reason: OutcomeReason,
  details: JSONObject,
): Promise<InStepSettled | null> {
  return writeSettlement(
    context,
    attempt,
    { outcome: { status: 'failed', reason }, details },
    null,
  );
}
