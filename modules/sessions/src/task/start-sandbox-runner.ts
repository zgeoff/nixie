import { subscribeToRecordCommits } from '@heynixie/log/records';
import { toErrorFields } from '@heynixie/logger';
import type { ResolvedProfile } from '@heynixie/models';
import {
  SandboxCountsUnreachableError,
  probeStoredKeyMissing,
  resolveModelCredentials,
} from '@heynixie/models';
import type { Sandbox } from '@heynixie/sandbox';
import { readSandboxOwners } from '@heynixie/sandbox';
import type { TaskRun } from '@heynixie/tasks/runs';
import type { RunStep, StepInput, StepResult, TaskUsage } from '@heynixie/tasks/task';
import {
  probePauseRequested,
  readRunningStep,
  readStartedTaskIDs,
  startClaimPool,
  waitForStepEnd,
} from '@heynixie/tasks/task';
import invariant from 'tiny-invariant';
import type { Actor } from 'xstate';
import { createActor } from 'xstate';
import { probeForgetFinished } from '../loop/probe-forget-finished';
import type { TaskImp, TaskImpParts } from '../sandbox/task-imp-machine';
import { taskImpMachine } from '../sandbox/task-imp-machine';
import { runConversationStep } from '../step/run-conversation-step';
import type { SessionCleanupCause } from '../types';
import type { AbandonedSandboxes } from '../utils/create-abandoned-sandboxes';
import { createAbandonedSandboxes } from '../utils/create-abandoned-sandboxes';
import { createWorkerSandbox } from '../utils/create-worker-sandbox';
import type { SessionGuard } from '../utils/make-session-guard';
import { makeSessionGuard } from '../utils/make-session-guard';
import { resolveModelGrant } from '../utils/resolve-model-grant';
import type { ModelGrantHolder } from '../utils/resolve-model-grant';
import { buildLimitResult } from './build-limit-result';
import { buildReachedLimit } from './build-reached-limit';
import { buildTaskRun } from './build-task-run';
import { cleanTaskSandboxes } from './clean-task-sandboxes';
import { cleanTaskSession } from './clean-task-session';
import { collectEndpointTools } from './collect-endpoint-tools';
import { getHarnessImage } from './get-harness-image';
import { holdTaskStep } from './hold-task-step';
import type { SystemTaskSession } from './make-system-task-runner';
import { makeSystemTaskRunner } from './make-system-task-runner';
import { collectCompactionDollars } from './meter/collect-compaction-dollars';
import { createStepMeter } from './meter/create-step-meter';
import { planTaskStep } from './plan-task-step';
import { planTaskTurnEnd } from './plan-task-turn-end';
import { probeOpenLoopRound } from './probe-open-loop-round';
import { readCleanedTaskIDs } from './read-cleaned-task-ids';
import { readRunUsage } from './read-run-usage';
import type { StartedRun } from './read-started-run';
import { readStartedRun } from './read-started-run';
import { releaseTaskImp } from './release-task-imp';
import { removeEndedTaskKeys } from './remove-ended-task-keys';
import { removeForgottenThreadSummaries } from './remove-forgotten-thread-summaries';
import { removeTaskSandboxes } from './remove-task-sandboxes';
import { runOpenRound } from './run-open-round';
import { runReportRerun } from './run-report-rerun';
import type { SandboxRunnerOptions } from './sandbox-runner-options';
import { stopTaskImps } from './stop-task-imps';

export interface SandboxRunner {
  readonly runStep: RunStep;

  // the step of a call's thread, which the call runner binds
  readonly runCallStep: RunStep;

  readonly cleanupSessions: (cause: SessionCleanupCause) => Promise<void>;

  // cleans the sessions as cleanupSessions does, then starts no task turn until nixie stops, so a
  // reset that stops nixie next leaves no task a moment to read again what it forgets
  readonly cleanupAndHoldSessions: (cause: SessionCleanupCause) => Promise<void>;

  readonly stopCleanups: () => void;
}

type TaskImpActor = Actor<typeof taskImpMachine>;

interface TaskRunner extends ModelGrantHolder {
  readonly options: SandboxRunnerOptions;
  readonly session: SystemTaskSession;
  readonly profiles: Readonly<Record<string, ResolvedProfile>>;

  readonly imps: Map<string, TaskImpActor>;

  // the version hash that each running endpoint started with, null for a task that has none
  readonly endpointHashes: Map<string, string | null>;
  readonly guards: Map<string, SessionGuard>;

  // the sandboxes whose guest's stop a loop step abandoned, which no task's imp uses again
  readonly abandoned: AbandonedSandboxes;

  readonly shutdown: AbortController;

  // set once a reset holds every task's turns until the stop
  isHeld: boolean;
}

export const startSandboxRunner = makeSystemTaskRunner<SandboxRunnerOptions, SandboxRunner>({
  role: 'task',
  start: async (options, session) => {
    const runner: TaskRunner = {
      options,
      session,
      profiles: resolveModelCredentials(options.models, options.credentials.resolveCredential),
      grants: new Map(),
      imps: new Map(),
      endpointHashes: new Map(),
      guards: new Map(),
      abandoned: createAbandonedSandboxes(options.log),
      shutdown: new AbortController(),
      isHeld: false,
    };

    // The task role's secret goes in at start, so a deployment that lacks it fails here and not at
    // the first started task. A stored key that no one has added yet waits for the first step.
    if (!(await probeStoredKeyMissing(options.credentials.store, session.profile))) {
      await resolveModelGrant(runner, session.profile);
    }

    session.defer(() => {
      runner.shutdown.abort(new Error('nixie is stopping'));

      return stopTaskImps(runner.imps);
    });

    const watch = startEndedTaskWatch(runner);

    session.defer(() => watch.stop());

    return {
      runStep: (input) => runStartedStep(runner, input),
      runCallStep: (input) => runCallTask(runner, input),
      cleanupSessions: (cause) => runTaskSessionCleanup(runner, cause),
      cleanupAndHoldSessions: (cause) => {
        runner.isHeld = true;

        return runTaskSessionCleanup(runner, cause);
      },
      stopCleanups: () => {
        runner.shutdown.abort(new Error('nixie is stopping'));
      },
    };
  },
});

interface EndedTaskWatch {
  readonly stop: () => Promise<void>;
}

// A step returns before its commit, and a close of an idle task runs no step, so the imp of a
// task that ended goes from a watch on the commits instead.
function startEndedTaskWatch(runner: TaskRunner): EndedTaskWatch {
  const context = runner.options.context;

  const sweep = startClaimPool<never>(context.clock, {
    size: 1,
    pollMs: 60_000,

    // The pool stops for good on a throw, so a failed sweep logs and waits for the next one.
    claim: async () => {
      try {
        await removeEndedTasks(runner);
      } catch (error) {
        runner.options.log('sandbox_runner.sweep_failed', toErrorFields(error), 'error');
      }

      return null;
    },
    run: async () => {},
    onError: (error) => {
      runner.options.log('sandbox_runner.watch_stopped', toErrorFields(error), 'error');
    },
  });

  const unsubscribe = subscribeToRecordCommits(context.log.writer, sweep.wake);

  return {
    stop: async () => {
      unsubscribe();

      await sweep.stop();
    },
  };
}

async function removeEndedTasks(runner: TaskRunner): Promise<void> {
  const options = runner.options;

  const owners = await readSandboxOwners(options.context.log, options.sandboxes.id);

  const candidates = [...new Set([...owners, ...runner.imps.keys()])];

  const ended = await readStartedTaskIDs(options.context, {
    end: 'ended',
    among: candidates,
  });

  // One task whose removal fails stays ended, so it is in the next sweep, and the rest go now.
  for (const taskID of ended) {
    try {
      await removeEndedTask(runner, taskID);
    } catch (error) {
      options.log('sandbox_runner.remove_failed', { taskID, ...toErrorFields(error) }, 'error');
    }
  }
}

async function removeEndedTask(runner: TaskRunner, taskID: string): Promise<void> {
  // before the sandboxes, which the sweep finds an ended task through
  await removeEndedTaskKeys(runner.options.context, taskID);

  const imp = resolveTaskImp(runner, taskID);
  const removed = Promise.withResolvers<number>();

  imp.send({ type: 'remove', reply: removed });

  const sandboxes = await removed.promise;

  runner.imps.delete(taskID);
  runner.endpointHashes.delete(taskID);
  runner.guards.delete(taskID);
  imp.stop();
  runner.options.log('sandbox_runner.task_removed', { taskID, sandboxes });
}

function resolveTaskImp(runner: TaskRunner, taskID: string): TaskImpActor {
  const held = runner.imps.get(taskID);

  if (held !== undefined) {
    return held;
  }

  const imp = createActor(taskImpMachine, {
    input: buildTaskImpParts(runner, taskID),
  });

  imp.start();
  runner.imps.set(taskID, imp);

  return imp;
}

// The sweep makes an imp only to remove its sandboxes, so the imp reads its task's run when a step
// needs it. Each call reads it again, so a read that failed never sticks to the imp.
function buildTaskImpParts(
  runner: TaskRunner,
  taskID: string,
  endpointTools?: readonly string[],
): TaskImpParts {
  const options = runner.options;

  return {
    startEndpoint: async () => {
      const run = await readStartedRun(runner, taskID);

      runner.endpointHashes.set(taskID, run.definitionHash);

      return options.tools.startRun({
        runID: taskID,
        thread: taskID,
        tools: endpointTools ?? collectEndpointTools(run),
        model: run.model,
        skills: run.skills,
        ...run.pinned,
        ...(run.hasSelfNoteGrant
          ? { hasSelfNoteGrant: true, selfNoteOnlyTools: run.selfNoteOnlyTools }
          : {}),
        toolUseMetaKey: run.harness.toolUseMetaKey,
      });
    },
    readSandbox: (id) => readCurrentSandbox(runner, taskID, id),
    createSandbox: async () => {
      const run = await readStartedRun(runner, taskID);
      const modelGrant = await resolveModelGrant(runner, run.profile);

      try {
        return await createWorkerSandbox({
          sandboxes: options.sandboxes,
          image: getHarnessImage(options.images, run.harness.imageKey),
          owner: taskID,
          limits: runner.session.limits,
          modelGrant,
          log: options.log,
          isAbandoned: runner.abandoned.isAbandoned,
        });
      } catch (error) {
        // A failed create lets the broker drop the grant's secret, so the next step grants again.
        runner.grants.delete(run.profile.profile.id);
        throw error;
      }
    },
    removeSandboxes: () => removeTaskSandboxes(options, taskID),
    isAbandoned: runner.abandoned.isAbandoned,
    onSleepFailed: (error) => {
      options.log('sandbox_runner.sleep_failed', { taskID, ...toErrorFields(error) }, 'error');
    },
  };
}

// The task's imp keeps its sandbox from step to step. A sandbox whose grant names an older stored
// key is no sandbox to keep, so the imp makes a new one that holds the replaced key.
async function readCurrentSandbox(
  runner: TaskRunner,
  taskID: string,
  id: string,
): Promise<Sandbox | null> {
  const current = await runner.options.sandboxes.read(id);

  if (current === null) {
    return null;
  }

  const run = await readStartedRun(runner, taskID);
  const modelGrant = await resolveModelGrant(runner, run.profile);

  return current.spec.grants.some((grant) => Bun.deepEquals(grant, modelGrant)) ? current : null;
}

// A forget's cleanup waits for the whole step, the imp's acquire and release included, so its purge
// never meets the imp part way through a change.
function runStartedStep(runner: TaskRunner, input: StepInput): Promise<StepResult> {
  return resolveTaskGuard(runner, input.taskID).withTurn(
    (invalidated) => runGuardedStep(runner, input, invalidated),
    { stepKey: input.stepKey, generation: input.lease.generation },
  );
}

function resolveTaskGuard(runner: TaskRunner, taskID: string): SessionGuard {
  const held = runner.guards.get(taskID);

  if (held !== undefined) {
    return held;
  }

  const guard = makeSessionGuard(runner.shutdown.signal, () => runner.isHeld);

  runner.guards.set(taskID, guard);

  return guard;
}

async function runGuardedStep(
  runner: TaskRunner,
  input: StepInput,
  invalidated: AbortSignal,
): Promise<StepResult> {
  const context = runner.options.context;

  invariant(input.run !== null, `the sandbox runner runs a task run, and ${input.taskID} has none`);

  const taskRun = input.run;

  const run = await readStartedRun(runner, input.taskID);

  // the loop step runs every step of a task run on a harness record with roles
  const isLoop = run.harness.roles !== null;

  // a loop step that ends before its turn, the report's rerun included, ends held after a forget
  if (isLoop) {
    input.holdEndingsWhen((tx) => probeForgetFinished(tx, input.startSequence));
  }

  const rerun = taskRun.reportID === null ? null : await runReportRerun({ context, run }, input);

  if (rerun !== null) {
    return rerun;
  }

  const usage = await readRunUsage(context, taskRun);

  const limits = taskRun.opened.limits;
  const held = runner.imps.get(input.taskID);

  const plan = planTaskStep({
    used: usage.used,
    limits,
    isImpAwake: held?.getSnapshot().matches('awake') === true,
  });

  const parts = { run, taskRun, invalidated, abandoned: runner.abandoned, ...usage };

  if (plan.kind === 'pause') {
    const reached = buildReachedLimit(plan.meter, usage.used, limits);
    const limit = buildLimitResult(input, reached, 'none');
    const isRoundOpen = isLoop ? await probeOpenLoopRound(context.log, input.taskID, run) : false;

    if (isRoundOpen) {
      return runTaskTurn(runner, input, parts, limit);
    }

    if (plan.isImpReleased && held !== undefined) {
      await releaseTaskImp(held);
    }

    return limit;
  }

  return runTaskTurn(runner, input, parts, null);
}

interface TaskTurnParts {
  readonly run: StartedRun;
  readonly taskRun: TaskRun;
  readonly invalidated: AbortSignal;
  readonly abandoned: AbandonedSandboxes;
  readonly used: TaskUsage;
}

async function runTaskTurn(
  runner: TaskRunner,
  input: StepInput,
  parts: TaskTurnParts,
  paused: StepResult | null,
): Promise<StepResult> {
  await renewStaleImp(runner, input.taskID, parts.run.definitionHash);

  const imp = resolveTaskImp(runner, input.taskID);
  const acquired = Promise.withResolvers<TaskImp>();

  imp.send({ type: 'acquire', reply: acquired });

  let held: TaskImp;

  try {
    held = await acquired.promise;
  } catch (error) {
    if (error instanceof SandboxCountsUnreachableError) {
      return holdTaskStep(runner.options.context.clock, input);
    }

    throw error;
  }

  if (paused !== null) {
    try {
      return await runOpenRound(runner.options, input, { ...parts, ...held }, paused);
    } finally {
      await releaseTaskImp(imp);
    }
  }

  const context = runner.options.context;
  const limits = parts.taskRun.opened.limits;
  const startedAtMs = context.clock.now();

  const meter = createStepMeter(
    { context, gateway: runner.options.gateway, logger: runner.options.log },
    {
      taskRun: parts.taskRun,
      used: parts.used,
      prices: parts.run.profile.profile.prices,
    },
  );

  const begun = await meter.begin(held.sandbox.id);

  if (begun.kind === 'held') {
    return holdTaskStep(runner.options.context.clock, input);
  }

  if (begun.kind === 'limit') {
    const limit = buildLimitResult(input, buildReachedLimit('dollars', begun.used, limits), 'none');

    try {
      const isRoundOpen =
        parts.run.harness.roles === null
          ? false
          : await probeOpenLoopRound(context.log, input.taskID, parts.run);

      return isRoundOpen
        ? await runOpenRound(runner.options, input, { ...parts, ...held }, limit)
        : limit;
    } finally {
      await releaseTaskImp(imp);
    }
  }

  const budget = begun.budget;

  const ended = await runConversationStep(
    buildTaskRun(runner.options, { ...parts, ...held, budget }),
    {
      ...input,
      interrupt: AbortSignal.any([input.interrupt, budget.signal]),
    },
  )
    .then((result) => ({ result, error: null }))
    .catch((error: unknown) => ({ result: null, error }));

  const spent = await meter.end(
    held.sandbox.id,
    startedAtMs,
    collectCompactionDollars(ended.result?.records ?? []),
  );

  const isPauseRequested = await probePauseRequested(context.log.writer.db, input.taskID);

  const plan = planTaskTurnEnd({
    isLimitReached: spent.isLimitReached,
    isPauseRequested,
    next: ended.result?.next ?? null,
  });

  if (plan.isImpReleased) {
    await releaseTaskImp(imp);
  }

  if (ended.result === null) {
    if (spent.isRefused) {
      return buildLimitResult(input, buildReachedLimit('dollars', spent.used, limits), 'worked');
    }

    throw ended.error;
  }

  return {
    ...ended.result,
    run: {
      activity: 'worked',
      ...(plan.isLimitReached ? { limit: buildReachedLimit('dollars', spent.used, limits) } : {}),
    },
  };
}

// An endpoint keeps the tool list of the version it started with. A task run that pins another
// version gets a new endpoint, and the imp's sandbox carries over by its owner.
async function renewStaleImp(
  runner: TaskRunner,
  taskID: string,
  definitionHash: string | null,
): Promise<void> {
  const held = runner.imps.get(taskID);

  if (
    held === undefined ||
    !runner.endpointHashes.has(taskID) ||
    runner.endpointHashes.get(taskID) === definitionHash
  ) {
    return;
  }

  runner.imps.delete(taskID);
  runner.endpointHashes.delete(taskID);
  held.stop();

  await held.getSnapshot().context.endpoint?.stop();
}

function runCallTask(runner: TaskRunner, input: StepInput): Promise<StepResult> {
  const calls = runner.options.calls;

  invariant(calls !== undefined, `the task ${input.taskID} is a call's, and calls are off`);

  return resolveTaskGuard(runner, input.taskID).withTurn(
    (invalidated) =>
      calls.runStep({
        context: runner.options.context,
        input,
        invalidated,
        runTurn: () => runGuardedStep(runner, input, invalidated),
        ...(runner.options.inStepActions ? { actions: runner.options.inStepActions } : {}),
        startTools: (names) => buildTaskImpParts(runner, input.taskID, names).startEndpoint(),
      }),
    { stepKey: input.stepKey, generation: input.lease.generation },
  );
}

async function runTaskSessionCleanup(
  runner: TaskRunner,
  cause: SessionCleanupCause,
): Promise<void> {
  try {
    await runner.options.calls?.clearSpeech?.();

    await removeForgottenThreadSummaries(runner.options.context, cause);

    const cleaned = await readCleanedTaskIDs(runner.options.context, cause);

    for (const taskID of cleaned) {
      await resolveTaskGuard(runner, taskID).withInvalidation(async (lastStep, stopping) => {
        if (lastStep !== undefined) {
          await waitForStepEnd({
            context: runner.options.context,
            readStep: () => readRunningStep(runner.options.context, taskID),
            step: lastStep,
            stopping,
          });
        }

        await cleanTaskSession(runner.options, {
          taskID,
          cause,
          cleanSandboxes: async (sandboxes) => {
            await cleanTaskSandboxes({
              run: await readStartedRun(runner, taskID),
              sandboxes,
              abandoned: runner.abandoned,
              resolveImp: () => resolveTaskImp(runner, taskID),
            });
          },
        });
      });
    }
  } finally {
    // A turn that was in flight can set a pause until it drains, so the clear comes last.
    runner.options.clearFetchPauses();
  }
}
