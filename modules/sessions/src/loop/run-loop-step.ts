import type { LogRecord } from '@heynixie/log/records';
import { readRecords } from '@heynixie/log/records';
import { buildStepRunID, waitAtFaultPoint } from '@heynixie/tasks/runner';
import type { StepResult } from '@heynixie/tasks/task';
import { buildTaskRun, runApprovedOnToken } from '../turn/run-approved-calls';
import type { LoopHarness, SessionStep } from '../types';
import { SessionInvalidatedError } from '../utils/session-invalidated-error';
import { buildLoopResult } from './build-loop-result';
import { buildLoopStepError } from './build-loop-step-error';
import { collectSinceCommit } from './collect-since-commit';
import { collectTurnRecords } from './collect-turn-records';
import type { StepWork } from './has-step-work';
import { hasStepWork } from './has-step-work';
import { pickRestartFailure } from './pick-restart-failure';
import { pickStepState } from './pick-step-state';
import type { TurnFacts } from './pick-turn-end';
import { pickTurnEnd } from './pick-turn-end';
import { probeStepCut } from './probe-step-cut';
import { readLoopRecords } from './read-loop-records';
import { runOpenRound } from './run-open-round';
import { runTurnRequest } from './run-turn-request';
import { StepCutError } from './step-cut-error';
import type { LoopStep } from './types';
import { writeInterruptedEnd } from './write-interrupted-end';
import { writeTurnInput } from './write-turn-input';

// One step of a turn on the transcript records: it recovers what an earlier step left, then sends
// at most one request and runs its tool round. Each record commits in a transaction of its own
// behind the lease, so a step that a kill cuts leaves records the next step goes on from.
export async function runLoopStep(
  started: SessionStep,
  loop: LoopHarness,
  work: StepWork,
): Promise<StepResult> {
  const inbox = await readCurrentInbox(started);

  const step = { ...started, input: { ...started.input, inbox } };

  const records = await readLoopRecords(step.run.context.log, step.input.taskID);

  if (!hasStepWork(records, { ...work, isTask: step.run.frame.kind === 'task' })) {
    return {
      next: 'wait',
      records: [],
      acknowledged: step.input.inbox.map((record) => record.sequence),
      sessionBoundary: step.input.sessionBoundary,
    };
  }

  const token = step.run.endpoint.startStep(
    buildStepRunID(step.input),
    undefined,
    buildTaskRun(step.input),
  );

  const loopStep: LoopStep = { step, loop, token: token.token, records };

  // the runner checks the cut before each ending it writes, so a step that fails after a forget
  // finished stores no failure text and hides no open request behind a commit
  step.input.holdEndingsWhen((tx) => probeStepCut(tx, loopStep));

  try {
    return await runTokenStep(loopStep);
  } catch (error) {
    if (isStepCut(error, loopStep)) {
      return buildHeldResult(loopStep);
    }

    if (NIXIE_TEST_BUILD) {
      await waitAtFaultPoint('loop.step.threw', { kind: 'task', id: step.input.taskID });
    }

    throw error;
  } finally {
    await token.stop();
  }
}

// The runner read the inbox before the session guard, and a forget can remove a key in between.
// The guard holds off any later cleanup, so the step reads each record again here and renders, and
// queries memory with, no text that a forget took.
async function readCurrentInbox(step: SessionStep): Promise<readonly LogRecord[]> {
  const inbox = step.input.inbox;

  if (inbox.length === 0) {
    return inbox;
  }

  const entries = await readRecords(step.run.context.log, {
    afterSequence: 0,
    sequences: inbox.map((record) => record.sequence),
    limit: inbox.length,
  });

  return entries.map((entry) => entry.record);
}

async function runTokenStep(loop: LoopStep): Promise<StepResult> {
  const log = loop.step.run.context.log;
  const taskID = loop.step.input.taskID;

  await runRestartRule(loop);

  const state = pickStepState(collectSinceCommit(loop.records));

  if (state.kind === 'open_round') {
    await runOpenRound(loop, state.message, state.calls);
  }

  if (state.kind === 'needs_request' && state.openRequest !== null) {
    await writeInterruptedEnd(loop, state.openRequest);
  }

  const isRequestDue =
    state.kind === 'needs_request' &&
    pickTurnEnd(state, collectTurnRecords(loop.records), pickTurnFacts(loop)) === null;

  if (isRequestDue) {
    await runApprovedBeforeRequest(loop);
    await writeTurnInput(loop);
    await runTurnRequest(loop);
  }

  // the tools module writes each call's records, so the step reads the thread again
  loop.records = await readLoopRecords(log, taskID);

  const settled = pickStepState(collectSinceCommit(loop.records));

  return buildLoopResult(
    { run: loop.step.run, inbox: loop.step.input.inbox, records: loop.records },
    settled,
    pickTurnFacts(loop),
  );
}

// A request still open when the rule stops the step counts as unanswered, so the step stores its
// end before it throws.
async function runRestartRule(loop: LoopStep): Promise<void> {
  const failure = pickRestartFailure(collectTurnRecords(loop.records), loop.step.input.stepKey, {
    isConversation: loop.step.run.frame.kind === 'conversation',
    unansweredLimit: loop.loop.unansweredLimit,
  });

  if (failure === null) {
    return;
  }

  const state = pickStepState(collectSinceCommit(loop.records));

  if (state.kind === 'needs_request' && state.openRequest !== null) {
    await writeInterruptedEnd(loop, state.openRequest);
  }

  throw buildLoopStepError(loop, failure.reason, {
    isWaitingForOwner: failure.reason === 'requests_unanswered',
  });
}

function pickTurnFacts(loop: LoopStep): TurnFacts {
  return {
    modelCallLimit: loop.step.run.modelCallLimit ?? null,
    isInterrupted: loop.step.input.interrupt.aborted,
  };
}

// An approved call that no step ran goes before the request, and its outcome joins the inbox the
// request reads.
async function runApprovedBeforeRequest(loop: LoopStep): Promise<void> {
  const run = loop.step.run;
  const actions = run.inStepActions;

  if (actions === undefined || !(await actions.probePending(loop.step.input.taskID))) {
    return;
  }

  const input = await runApprovedOnToken(run, {
    actions,
    input: loop.step.input,
    token: loop.token,
  });

  loop.step = { ...loop.step, input };
}

// A forget's finish refused one of the step's writes, or a session cleanup aborted the step.
function isStepCut(error: unknown, loop: LoopStep): boolean {
  const signal = loop.step.signal;

  return (
    error instanceof StepCutError ||
    error instanceof SessionInvalidatedError ||
    (signal.aborted && signal.reason instanceof SessionInvalidatedError)
  );
}

// The step ends with no commit, and the next step reads every record again and recovers what this
// one left, as after a kill.
function buildHeldResult(loop: LoopStep): StepResult {
  return {
    next: 'continue',
    records: [],
    acknowledged: [],
    sessionBoundary: loop.step.input.sessionBoundary,
    isHeld: true,
  };
}
