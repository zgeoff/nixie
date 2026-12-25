import { FILE_SUBJECT_TYPE } from '@heynixie/files';
import type { Files } from '@heynixie/files';
import type { Clock, PrepareContext, SubjectRef } from '@heynixie/kernel';
import type { OpenSandbox, RefusingSandboxes } from '@heynixie/sandboxes';
import { CODE_RUN_LIMITS, CODE_RUN_MESSAGES } from '../constants.ts';
import type { CodeRunInput } from '../inputs/code-run-input.ts';
import type {
  CodeFile,
  CodeInputPorts,
  CodeOptions,
  CodeScope,
  CodeStep,
  FinishedRun,
  PreparedRun,
  StagedOutput,
  WrittenFile,
} from '../types.ts';
import { buildPreparedRun } from './build-prepared-run.ts';
import { collectFileEntries } from './collect-file-entries.ts';
import { pickFailureCode } from './pick-failure-code.ts';
import { readInputFiles } from './read-input-files.ts';
import { readOwnedInputs } from './read-owned-inputs.ts';
import { readRunInputs } from './read-run-inputs.ts';
import { runCodeProgram } from './run-code-program.ts';
import { waitWithinLimit } from './wait-within-limit.ts';

export interface CodeRunPlan {
  // null when the distribution has no code image
  readonly runs: RefusingSandboxes | null;
  readonly clock: Clock;
  readonly files: Pick<Files, 'readInfo' | 'readBytes' | 'stage'>;
  readonly onFailure: CodeOptions['onFailure'];
  readonly ports: CodeInputPorts;
}

// Reads every input again, because a card can wait for days, then runs the program in a sandbox of
// its own, which it closes on every way out, and stages each file the program wrote. It saves
// nothing: the run step saves the files.
export async function prepareCodeRun(
  plan: CodeRunPlan,
  input: CodeRunInput,
  context: PrepareContext<CodeScope>,
): Promise<PreparedRun> {
  const runs = plan.runs;

  if (runs === null) {
    return { kind: 'refused', message: CODE_RUN_MESSAGES.noImage };
  }

  const owned = await readRunInputs(plan.files, context, input, () =>
    context.read((tx) => readOwnedInputs(plan.ports, tx.wired, context.action, input)),
  );

  if (owned.kind === 'refused') {
    return owned;
  }

  const entries = collectFileEntries(input);

  const resolved = await readInputFiles(plan.files, context, entries);

  if (resolved.kind === 'refused') {
    return resolved;
  }

  const finished = await runWithinCallLimit(
    { ...plan, runs },
    { input, files: [...resolved.files, ...owned.files] },
    context.signal,
  );

  if (finished.kind === 'refused') {
    return finished;
  }

  const { written, ...ending } = finished;

  return {
    ...ending,
    staged: await stageWritten(plan.files, written, context),
    inputs: collectSubjects([
      ...entries.map((entry) => ({ type: FILE_SUBJECT_TYPE, id: entry.fileID })),
      ...owned.subjects,
    ]),
  };
}

interface SandboxedPlan extends CodeRunPlan {
  readonly runs: RefusingSandboxes;
}

interface SandboxedRun {
  readonly input: CodeRunInput;
  readonly files: readonly CodeFile[];
}

// Where the run is, for its report should it break.
interface RunTrace {
  // null until the sandbox is open
  sandboxID: string | null;
  step: CodeStep;
}

// Answers within the call limit when the create, the copy in, the program or the copy out hangs. A
// call past its limit closes its sandbox, and the sandboxes service destroys it after the call
// answers. Once the program's work is out, a slow destroy costs its own wait and never the output.
async function runWithinCallLimit(
  plan: SandboxedPlan,
  run: SandboxedRun,
  signal: AbortSignal,
): Promise<FinishedRun> {
  const deadlineMs = plan.clock.now() + CODE_RUN_LIMITS.callMs;

  const call = new AbortController();

  const trace: RunTrace = { sandboxID: null, step: 'copy-in' };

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
        writeRunFailure(plan, trace, 'CALL_TIME_LIMIT');
      }

      call.abort();

      return { kind: 'refused', message: CODE_RUN_MESSAGES.callTimeout };
    }

    if (outcome.kind === 'failed') {
      return { kind: 'refused', message: CODE_RUN_MESSAGES.runFailed };
    }

    const ended = outcome.value;

    // The service holds the slot until the sandbox is gone, and a stop waits, so no sandbox outlives
    // the host.
    if (ended.closing !== null) {
      await (signal.aborted
        ? ended.closing
        : waitWithinLimit(
            ended.closing,
            plan.clock,
            plan.clock.now() + CODE_RUN_LIMITS.destroyWaitMs,
          ));
    }

    return ended.run;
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

interface EndedRun {
  readonly run: FinishedRun;

  // settles once the sandbox is destroyed, or null when none was opened
  readonly closing: Promise<void> | null;
}

async function runInSandbox(
  plan: SandboxedPlan,
  run: SandboxedRun,
  control: CallControl,
): Promise<EndedRun> {
  if (control.call.signal.aborted) {
    return { run: { kind: 'refused', message: CODE_RUN_MESSAGES.stopped }, closing: null };
  }

  const opened = await openRunSandbox(plan.runs, control);

  if (opened.kind === 'refused') {
    return { run: opened, closing: null };
  }

  const finished = await runInOpenSandbox(plan, run, opened.sandbox, control);

  return { run: finished, closing: opened.sandbox.close() };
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

async function runInOpenSandbox(
  plan: SandboxedPlan,
  run: SandboxedRun,
  sandbox: OpenSandbox,
  control: CallControl,
): Promise<FinishedRun> {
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
      sandbox,
      clock: plan.clock,
      language: run.input.language,
      program: run.input.program,
      files: run.files,
      stop,
      onStep: (step) => {
        control.trace.step = step;
      },
    });

    return buildPreparedRun(program);
  } catch (error) {
    // The end of the call closes the sandbox under the program, which fails the step that was
    // running. A stop is no failure, and the call's limit is reported already.
    if (!control.call.signal.aborted) {
      writeRunFailure(plan, control.trace, pickFailureCode(error));
    }

    const message = control.hostSignal.aborted
      ? CODE_RUN_MESSAGES.stopped
      : CODE_RUN_MESSAGES.runFailed;

    return { kind: 'refused', message };
  } finally {
    control.call.signal.removeEventListener('abort', onCallEnd);
  }
}

// A run with no sandbox yet has nothing to report, because the sandboxes service reports the create.
function writeRunFailure(
  plan: Pick<CodeRunPlan, 'onFailure'>,
  trace: Readonly<RunTrace>,
  code: string,
): void {
  if (trace.sandboxID === null) {
    return;
  }

  try {
    plan.onFailure({ sandboxID: trace.sandboxID, step: trace.step, code });
  } catch {
    // The report is lost, and the run still answers.
  }
}

// Each file the program wrote, by its bare name, waits staged for the run step to save.
async function stageWritten(
  files: Pick<Files, 'stage'>,
  written: readonly WrittenFile[],
  context: PrepareContext<CodeScope>,
): Promise<readonly StagedOutput[]> {
  const outputs: StagedOutput[] = [];

  for (const file of written) {
    const stage = await files.stage(
      { name: file.path, mediaType: file.mediaType, bytes: file.content },
      context,
    );

    outputs.push({
      staged: stage.staged,
      path: file.path,
      mediaType: file.mediaType,
      bytes: file.content.byteLength,
      stream: file.stream,
    });
  }

  return outputs;
}

function collectSubjects(subjects: readonly SubjectRef[]): readonly SubjectRef[] {
  return [...new Map(subjects.map((ref) => [`${ref.type} ${ref.id}`, ref])).values()];
}
