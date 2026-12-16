import type { Clock, PrepareScope } from '@heynixie/core';
import type { FileSpec, Sandbox, SandboxAdapter } from '@heynixie/sandbox';
import {
  CODE_RUN_LIMITS,
  CODE_RUN_MESSAGES,
  CODE_RUN_OWNER,
  CODE_RUN_SANDBOX_LIMITS,
} from '../constants.ts';
import { pickScope } from '../state/pick-scope.ts';
import type { CodeRunInput, PreparedRun, UsedInput } from '../types.ts';
import { buildPreparedRun } from './build-prepared-run.ts';
import type { CodeRunCleanup } from './destroy-code-sandbox.ts';
import { destroyCodeSandbox } from './destroy-code-sandbox.ts';
import { formatCodeRunSize } from './format-code-run-size.ts';
import type { CodeRunSlots } from './make-code-run-slots.ts';
import { readInputFiles } from './read-input-files.ts';
import { runCodeProgram } from './run-code-program.ts';
import { waitWithinLimit } from './wait-within-limit.ts';

export interface CodeRunPlan {
  readonly sandboxes: SandboxAdapter;
  readonly image: string;
  readonly clock: Clock;
  readonly slots: CodeRunSlots;
}

// Reads the inputs in the caller's scope, then runs the program in a sandbox of its own, which it
// destroys on every way out. It stores nothing: the run step checks the inputs again and writes.
export function prepareCodeRun(
  plan: CodeRunPlan,
  input: CodeRunInput,
  signal: AbortSignal,
  scope: PrepareScope,
): Promise<PreparedRun> {
  const scopeKey = pickScope(scope.context);
  const resolved = scope.read((tx) => readInputFiles(tx, scopeKey, input.files ?? []));

  if (resolved.kind === 'refused') {
    return Promise.resolve(resolved);
  }

  const bytes =
    Buffer.byteLength(input.program) +
    resolved.files.reduce((sum, spec) => sum + spec.content.byteLength, 0);

  if (bytes > CODE_RUN_LIMITS.inputBytes) {
    const size = formatCodeRunSize(bytes);
    const limit = formatCodeRunSize(CODE_RUN_LIMITS.inputBytes);

    return Promise.resolve({
      kind: 'refused',
      message: `The inputs come to ${size}, past the limit of ${limit}.`,
    });
  }

  if (!plan.slots.take()) {
    return Promise.resolve({ kind: 'refused', message: CODE_RUN_MESSAGES.runsAtOnce });
  }

  return runWithinCallLimit(
    plan,
    { input, files: resolved.files, inputs: resolved.inputs, scope: scopeKey },
    signal,
  );
}

interface SandboxedRun {
  readonly input: CodeRunInput;
  readonly files: readonly FileSpec[];
  readonly inputs: readonly UsedInput[];
  readonly scope: string;
}

interface CallState {
  sandbox: Sandbox | null;
}

// Answers within the call limit, whichever step hangs: create, copy in, the program, copy out or
// destroy. A call past its limit leaves its cleanup to go on after it answers.
async function runWithinCallLimit(
  plan: CodeRunPlan,
  run: SandboxedRun,
  signal: AbortSignal,
): Promise<PreparedRun> {
  const deadlineMs = plan.clock.now() + CODE_RUN_LIMITS.callMs;

  const cleanup: CodeRunCleanup = {
    clock: plan.clock,
    release: buildReleaseOnce(plan.slots),
    endsAtMs: deadlineMs + CODE_RUN_LIMITS.cleanupMs,
  };

  const stop = new AbortController();

  const onStop = () => {
    stop.abort();
  };

  signal.addEventListener('abort', onStop, { once: true });

  // a host that stopped before the listener was added still stops the program
  if (signal.aborted) {
    stop.abort();
  }

  const state: CallState = { sandbox: null };

  try {
    const outcome = await waitWithinLimit(
      runInSandbox(plan, run, { cleanup, stop, state }),
      plan.clock,
      deadlineMs,
    );

    if (outcome.kind === 'timed-out') {
      stop.abort();
      void cleanUpLateCall(cleanup, state);

      return { kind: 'refused', message: CODE_RUN_MESSAGES.callTimeout };
    }

    return outcome.kind === 'settled'
      ? outcome.value
      : { kind: 'refused', message: CODE_RUN_MESSAGES.runFailed };
  } finally {
    signal.removeEventListener('abort', onStop);
  }
}

function buildReleaseOnce(slots: CodeRunSlots): () => void {
  const state = { isReleased: false };

  return () => {
    if (!state.isReleased) {
      state.isReleased = true;

      slots.release();
    }
  };
}

interface CallControl {
  readonly cleanup: CodeRunCleanup;
  readonly stop: AbortController;
  readonly state: CallState;
}

async function runInSandbox(
  plan: CodeRunPlan,
  run: SandboxedRun,
  control: CallControl,
): Promise<PreparedRun> {
  if (control.stop.signal.aborted) {
    control.cleanup.release();

    return { kind: 'refused', message: CODE_RUN_MESSAGES.stopped };
  }

  const creating = plan.sandboxes.create({
    image: plan.image,
    owner: CODE_RUN_OWNER,
    limits: CODE_RUN_SANDBOX_LIMITS,
    toolRoute: false,
  });

  const created = await waitWithinLimit(creating, plan.clock, control.cleanup.endsAtMs);

  if (created.kind !== 'settled') {
    control.cleanup.release();

    if (created.kind === 'timed-out') {
      void destroyLateSandbox(control.cleanup, creating);
    }

    return { kind: 'refused', message: CODE_RUN_MESSAGES.startFailed };
  }

  const sandbox = created.value;

  control.state.sandbox = sandbox;

  try {
    // the host stopped, or the call passed its limit, while the sandbox was being created
    if (control.stop.signal.aborted) {
      return { kind: 'refused', message: CODE_RUN_MESSAGES.stopped };
    }

    const program = await runCodeProgram({
      sandbox,
      clock: plan.clock,
      language: run.input.language,
      program: run.input.program,
      files: run.files,
      stop: control.stop,
    });

    return buildPreparedRun(run.scope, run.inputs, program);
  } catch {
    return { kind: 'refused', message: CODE_RUN_MESSAGES.runFailed };
  } finally {
    await destroyCodeSandbox(control.cleanup, sandbox);
  }
}

// A create that answers after the cleanup ended still makes a sandbox, which goes when it arrives.
async function destroyLateSandbox(
  cleanup: CodeRunCleanup,
  creating: Promise<Sandbox>,
): Promise<void> {
  try {
    const late = await creating;

    await destroyCodeSandbox(cleanup, late);
  } catch {
    // a create that failed made no sandbox
  }
}

// A call past its limit destroys the sandbox it has, even when a step inside it still hangs. A
// create that has not answered frees the slot when it does, or when the cleanup ends.
async function cleanUpLateCall(cleanup: CodeRunCleanup, state: CallState): Promise<void> {
  if (state.sandbox !== null) {
    await destroyCodeSandbox(cleanup, state.sandbox);
  }
}
