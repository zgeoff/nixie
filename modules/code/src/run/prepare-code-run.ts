import type { Files } from '@heynixie/files';
import type { Clock, PrepareContext } from '@heynixie/kernel';
import type { OpenSandbox, RefusingSandboxes } from '@heynixie/sandboxes';
import type { z } from 'zod';
import { CODE_RUN_LIMITS, CODE_RUN_MESSAGES } from '../constants.ts';
import type { codeRunInput } from '../inputs/code-run-input.ts';
import type {
  CodeFile,
  CodeOptions,
  CodeSandbox,
  CodeScope,
  CollectedOutput,
  FinishedRun,
  PreparedRun,
} from '../types.ts';
import { buildFailureReason } from './build-failure-reason.ts';
import { buildPreparedRun } from './build-prepared-run.ts';
import { formatCodeRunSize } from './format-code-run-size.ts';
import { readInputFiles } from './read-input-files.ts';
import { readInputSize } from './read-input-size.ts';
import { runCodeProgram } from './run-code-program.ts';
import { waitWithinLimit } from './wait-within-limit.ts';

type CodeRunInput = z.infer<typeof codeRunInput>;

export interface CodeRunPlan {
  // null when the distribution has no code image
  readonly runs: RefusingSandboxes | null;
  readonly clock: Clock;
  readonly files: Pick<Files, 'readInfo' | 'readBytes' | 'stage'>;
  readonly onFailure: CodeOptions['onFailure'];
  readonly scrubText: CodeOptions['scrubText'];
}

// Checks the inputs' total size from their facts, reads the inputs the caller may open, then runs
// the program in a sandbox of its own, which it closes on every way out, and stages each file the
// program wrote. It saves nothing: the run step saves the files.
export async function prepareCodeRun(
  plan: CodeRunPlan,
  input: CodeRunInput,
  context: PrepareContext<CodeScope>,
): Promise<PreparedRun> {
  const runs = plan.runs;

  if (runs === null) {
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

  const finished = await runWithinCallLimit(
    { ...plan, runs },
    { input, files: resolved.files },
    context.signal,
  );

  return stageWritten(plan.files, finished, context);
}

interface SandboxedPlan extends CodeRunPlan {
  readonly runs: RefusingSandboxes;
}

interface SandboxedRun {
  readonly input: CodeRunInput;
  readonly files: readonly CodeFile[];
}

// What the run leaves to its report, should it break.
interface RunTrace {
  // null until the sandbox is open
  sandboxID: string | null;

  // what each command in the sandbox printed
  readonly outputs: CollectedOutput[];
}

// Answers within the call limit, whichever step hangs: create, copy in, the program, copy out or
// destroy. A call past its limit closes its sandbox, and the sandboxes service destroys it after
// the call answers.
async function runWithinCallLimit(
  plan: SandboxedPlan,
  run: SandboxedRun,
  signal: AbortSignal,
): Promise<FinishedRun> {
  const deadlineMs = plan.clock.now() + CODE_RUN_LIMITS.callMs;

  const call = new AbortController();

  const trace: RunTrace = { sandboxID: null, outputs: [] };

  // A host that stops closes the sandbox at once, which ends the program with it, so the stop need
  // not wait out the program's grace for a signal it may ignore.
  const onStop = () => {
    call.abort();
  };

  signal.addEventListener('abort', onStop, { once: true });

  // a host that stopped before the listener was added still ends the call
  if (signal.aborted) {
    call.abort();
  }

  try {
    const outcome = await waitWithinLimit(
      runInSandbox(plan, run, { call, hostSignal: signal, trace }),
      plan.clock,
      deadlineMs,
    );

    if (outcome.kind === 'timed-out') {
      if (!signal.aborted) {
        writeRunFailure(plan, run, trace, new Error('it took more than 120 s'));
      }

      call.abort();

      return { kind: 'refused', message: CODE_RUN_MESSAGES.callTimeout };
    }

    return outcome.kind === 'settled'
      ? outcome.value
      : { kind: 'refused', message: CODE_RUN_MESSAGES.runFailed };
  } finally {
    signal.removeEventListener('abort', onStop);
  }
}

interface CallControl {
  // aborts at the call limit or when the host stops, which closes the sandbox
  readonly call: AbortController;

  // aborts only when the host stops
  readonly hostSignal: AbortSignal;
  readonly trace: RunTrace;
}

async function runInSandbox(
  plan: SandboxedPlan,
  run: SandboxedRun,
  control: CallControl,
): Promise<FinishedRun> {
  if (control.call.signal.aborted) {
    return { kind: 'refused', message: CODE_RUN_MESSAGES.stopped };
  }

  const opened = await openRunSandbox(plan.runs, control);

  if (opened.kind === 'refused') {
    return opened;
  }

  const sandbox = opened.sandbox;

  control.trace.sandboxID = sandbox.sandboxID;

  // The program stops at its wall time and still leaves its files to copy out; the end of the call
  // stops it too.
  const stop = new AbortController();

  const onCallEnd = () => {
    stop.abort();
  };

  control.call.signal.addEventListener('abort', onCallEnd, { once: true });

  try {
    const program = await runCodeProgram({
      sandbox: withTracedOutput(sandbox, control.trace),
      clock: plan.clock,
      language: run.input.language,
      program: run.input.program,
      files: run.files,
      stop,
    });

    return buildPreparedRun(program);
  } catch (error) {
    // The end of the call closes the sandbox under the program, which fails the step that was
    // running. A stop is no failure, and the call's limit is reported already.
    if (!control.call.signal.aborted) {
      writeRunFailure(plan, run, control.trace, error);
    }

    const message = control.hostSignal.aborted
      ? CODE_RUN_MESSAGES.stopped
      : CODE_RUN_MESSAGES.runFailed;

    return { kind: 'refused', message };
  } finally {
    control.call.signal.removeEventListener('abort', onCallEnd);

    // A destroy that hangs past the call limit would lose the program's output. The service holds
    // the slot until the sandbox is gone, and a stop waits, so no sandbox outlives the host.
    const closing = sandbox.close();

    await (control.hostSignal.aborted
      ? closing
      : waitWithinLimit(closing, plan.clock, plan.clock.now() + CODE_RUN_LIMITS.destroyWaitMs));
  }
}

type OpenedRun =
  | { readonly kind: 'open'; readonly sandbox: OpenSandbox }
  | { readonly kind: 'refused'; readonly message: string };

// Opens the run's sandbox, which the end of the call closes, or says why there is none.
async function openRunSandbox(runs: RefusingSandboxes, control: CallControl): Promise<OpenedRun> {
  try {
    const sandbox = await runs.open({ signal: control.call.signal });

    return sandbox === null
      ? { kind: 'refused', message: CODE_RUN_MESSAGES.runsAtOnce }
      : { kind: 'open', sandbox };
  } catch {
    const message = control.hostSignal.aborted
      ? CODE_RUN_MESSAGES.stopped
      : CODE_RUN_MESSAGES.startFailed;

    return { kind: 'refused', message };
  }
}

function withTracedOutput(sandbox: CodeSandbox, trace: RunTrace): CodeSandbox {
  return {
    ...sandbox,
    exec: async (command, signal) => {
      const result = await sandbox.exec(command, signal);

      trace.outputs.push(result.stdout, result.stderr);

      return result;
    },
  };
}

// A run with no sandbox yet has nothing to report, because the sandboxes service reports the create.
function writeRunFailure(
  plan: SandboxedPlan,
  run: SandboxedRun,
  trace: RunTrace,
  error: unknown,
): void {
  if (trace.sandboxID === null) {
    return;
  }

  const decoder = new TextDecoder();

  const held = [run.input.program, ...trace.outputs.map((output) => decoder.decode(output.bytes))];

  try {
    const reason = buildFailureReason(error, held, plan.scrubText);

    plan.onFailure({ sandboxID: trace.sandboxID, reason });
  } catch {
    // The report is lost, and the run still answers.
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
