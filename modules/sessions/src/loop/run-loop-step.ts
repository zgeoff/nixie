import { buildStepRunID } from '@heynixie/tasks/runner';
import type { StepResult } from '@heynixie/tasks/task';
import { buildTaskRun, runApprovedOnToken } from '../turn/run-approved-calls';
import type { LoopHarness, SessionStep } from '../types';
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
import { readLoopRecords } from './read-loop-records';
import { runOpenRound } from './run-open-round';
import { runTurnRequest } from './run-turn-request';
import type { LoopStep } from './types';
import { writeInterruptedEnd } from './write-interrupted-end';
import { writeTurnInput } from './write-turn-input';

// One step of a turn on the transcript records: it recovers what an earlier step left, then sends
// at most one request and runs its tool round. Each record commits in a transaction of its own
// behind the lease, so a step that a kill cuts leaves records the next step goes on from.
export async function runLoopStep(
  step: SessionStep,
  loop: LoopHarness,
  work: StepWork,
): Promise<StepResult> {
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

  try {
    return await runTokenStep({ step, loop, token: token.token, records });
  } finally {
    await token.stop();
  }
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
