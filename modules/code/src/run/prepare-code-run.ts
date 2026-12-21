import type { Files } from '@heynixie/files';
import type { Clock, PrepareContext } from '@heynixie/kernel';
import type { z } from 'zod';
import {
  CODE_RUN_LIMITS,
  CODE_RUN_MESSAGES,
  CODE_RUN_OWNER,
  CODE_RUN_SANDBOX_LIMITS,
} from '../constants.ts';
import type { codeRunInput } from '../inputs/code-run-input.ts';
import type {
  CodeFile,
  CodeSandbox,
  CodeSandboxes,
  CodeScope,
  FinishedRun,
  PreparedRun,
} from '../types.ts';
import { buildPreparedRun } from './build-prepared-run.ts';
import type { CodeRunCleanup } from './destroy-code-sandbox.ts';
import { destroyCodeSandbox } from './destroy-code-sandbox.ts';
import { formatCodeRunSize } from './format-code-run-size.ts';
import type { CodeRunSlots } from './make-code-run-slots.ts';
import { readInputFiles } from './read-input-files.ts';
import { readInputSize } from './read-input-size.ts';
import { runCodeProgram } from './run-code-program.ts';
import { waitWithinLimit } from './wait-within-limit.ts';

type CodeRunInput = z.infer<typeof codeRunInput>;

export interface CodeRunPlan {
  readonly sandboxes: CodeSandboxes | null;
  readonly image: string;
  readonly clock: Clock;
  readonly slots: CodeRunSlots;
  readonly files: Pick<Files, 'readInfo' | 'readBytes' | 'stage'>;
}

// Checks the inputs' total size from their facts, reads the inputs the caller may open, then runs the program in a sandbox of its own, which it
// destroys on every way out, and stages each file the program wrote. It saves nothing: the run step
// checks the inputs again, then saves the files.
export async function prepareCodeRun(
  plan: CodeRunPlan,
  input: CodeRunInput,
  context: PrepareContext<CodeScope>,
): Promise<PreparedRun> {
  const sandboxes = plan.sandboxes;

  if (sandboxes === null) {
    return { kind: 'refused', message: CODE_RUN_MESSAGES.noImage };
  }

  const entries = input.files ?? [];

  const measured = await readInputSize(plan.files, context, entries);

  if (measured.kind === 'refused') {
    return measured;
  }

  const bytes = Buffer.byteLength(input.program) + measured.bytes;

  if (bytes > CODE_RUN_LIMITS.inputBytes) {
    const size = formatCodeRunSize(bytes);
    const limit = formatCodeRunSize(CODE_RUN_LIMITS.inputBytes);

    return {
      kind: 'refused',
      message: `The inputs come to ${size}, past the limit of ${limit}. Pass fewer or smaller files.`,
    };
  }

  const resolved = await readInputFiles(plan.files, context, entries);

  if (resolved.kind === 'refused') {
    return resolved;
  }

  if (!plan.slots.take()) {
    return { kind: 'refused', message: CODE_RUN_MESSAGES.runsAtOnce };
  }

  const finished = await runWithinCallLimit(
    { ...plan, sandboxes },
    { input, files: resolved.files, inputs: entries.map((entry) => entry.file) },
    context.signal,
  );

  return stageWritten(plan.files, finished, context);
}

interface SandboxedPlan extends CodeRunPlan {
  readonly sandboxes: CodeSandboxes;
}

interface SandboxedRun {
  readonly input: CodeRunInput;
  readonly files: readonly CodeFile[];
  readonly inputs: readonly string[];
}

interface CallState {
  sandbox: CodeSandbox | null;
}

// Answers within the call limit, whichever step hangs: create, copy in, the program, copy out or
// destroy. A call past its limit leaves its cleanup to go on after it answers.
async function runWithinCallLimit(
  plan: SandboxedPlan,
  run: SandboxedRun,
  signal: AbortSignal,
): Promise<FinishedRun> {
  const deadlineMs = plan.clock.now() + CODE_RUN_LIMITS.callMs;

  const cleanup: CodeRunCleanup = {
    clock: plan.clock,
    release: buildReleaseOnce(plan.slots),
    endsAtMs: deadlineMs + CODE_RUN_LIMITS.cleanupMs,
  };

  const stop = new AbortController();

  const state: CallState = { sandbox: null };

  // A host that stops destroys the sandbox at once, which ends the program with it, so the stop
  // need not wait out the program's grace for a signal it may ignore.
  const onStop = () => {
    stop.abort();
    void cleanUpLateCall(cleanup, state);
  };

  signal.addEventListener('abort', onStop, { once: true });

  // a host that stopped before the listener was added still stops the program
  if (signal.aborted) {
    stop.abort();
  }

  try {
    const outcome = await waitWithinLimit(
      runInSandbox(plan, run, { cleanup, stop, state, hostSignal: signal }),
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

// A call past its limit destroys the sandbox it has, even when a step inside it still hangs. A
// create that has not answered frees the slot when it does, or when the cleanup ends.
async function cleanUpLateCall(cleanup: CodeRunCleanup, state: CallState): Promise<void> {
  if (state.sandbox !== null) {
    await destroyCodeSandbox(cleanup, state.sandbox);
  }
}

interface CallControl {
  readonly cleanup: CodeRunCleanup;
  readonly stop: AbortController;
  readonly state: CallState;

  // aborts only when the host stops; the stop controller also aborts at the wall time
  readonly hostSignal: AbortSignal;
}

async function runInSandbox(
  plan: SandboxedPlan,
  run: SandboxedRun,
  control: CallControl,
): Promise<FinishedRun> {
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

    return buildPreparedRun(run.inputs, program);
  } catch {
    // a stop destroys the sandbox under the program, which fails the step that was running
    const message = control.hostSignal.aborted
      ? CODE_RUN_MESSAGES.stopped
      : CODE_RUN_MESSAGES.runFailed;

    return { kind: 'refused', message };
  } finally {
    await destroyCodeSandbox(control.cleanup, sandbox);
  }
}

// A create that answers after the cleanup ended still makes a sandbox, which goes when it arrives.
async function destroyLateSandbox(
  cleanup: CodeRunCleanup,
  creating: Promise<CodeSandbox>,
): Promise<void> {
  try {
    const late = await creating;

    await destroyCodeSandbox(cleanup, late);
  } catch {
    // a create that failed made no sandbox
  }
}

// Each file the program wrote, named by its path under out/, waits staged for the run step to save.
async function stageWritten(
  files: Pick<Files, 'stage'>,
  finished: FinishedRun,
  context: PrepareContext<CodeScope>,
): Promise<PreparedRun> {
  if (finished.kind === 'refused') {
    return finished;
  }

  const { written, ...ending } = finished;
  const staged = [];

  for (const file of written) {
    const name = file.path.replace(/^out\//u, '');

    const one = await files.stage(
      { name, mediaType: file.mediaType, bytes: file.content },
      context,
    );

    staged.push(one);
  }

  return { ...ending, staged };
}
