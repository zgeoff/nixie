import type { Clock, PrepareScope } from '@heynixie/core';
import type { FileSpec, Sandbox, SandboxAdapter } from '@heynixie/sandbox';
import { CODE_RUN_LIMITS, CODE_RUN_OWNER, CODE_RUN_SANDBOX_LIMITS } from '../constants.ts';
import { pickScope } from '../state/pick-scope.ts';
import type { CodeRunInput, PreparedRun, UsedInput } from '../types.ts';
import { buildPreparedRun } from './build-prepared-run.ts';
import { formatCodeRunSize } from './format-code-run-size.ts';
import type { CodeRunSlots } from './make-code-run-slots.ts';
import { readInputFiles } from './read-input-files.ts';
import { runCodeProgram } from './run-code-program.ts';

export interface CodeRunPlan {
  readonly sandboxes: SandboxAdapter;
  readonly image: string;
  readonly clock: Clock;
  readonly slots: CodeRunSlots;
}

const RUNS_AT_ONCE_MESSAGE =
  '2 code runs are in progress, which is the most at once. Call again when one has returned.';

// Reads the inputs in the caller's scope, then runs the program in a sandbox of its own, which it
// destroys on every way out. It stores nothing: the run step checks the inputs again and writes.
export async function prepareCodeRun(
  plan: CodeRunPlan,
  input: CodeRunInput,
  signal: AbortSignal,
  scope: PrepareScope,
): Promise<PreparedRun> {
  const scopeKey = pickScope(scope.context);
  const resolved = scope.read((tx) => readInputFiles(tx, scopeKey, input.files ?? []));

  if (resolved.kind === 'refused') {
    return resolved;
  }

  const bytes =
    Buffer.byteLength(input.program) +
    resolved.files.reduce((sum, spec) => sum + spec.content.byteLength, 0);

  if (bytes > CODE_RUN_LIMITS.inputBytes) {
    const size = formatCodeRunSize(bytes);
    const limit = formatCodeRunSize(CODE_RUN_LIMITS.inputBytes);

    return { kind: 'refused', message: `The inputs come to ${size}, past the limit of ${limit}.` };
  }

  if (!plan.slots.take()) {
    return { kind: 'refused', message: RUNS_AT_ONCE_MESSAGE };
  }

  try {
    return await runInSandbox(
      plan,
      { input, files: resolved.files, inputs: resolved.inputs, scope: scopeKey },
      signal,
    );
  } finally {
    plan.slots.release();
  }
}

interface SandboxedRun {
  readonly input: CodeRunInput;
  readonly files: readonly FileSpec[];
  readonly inputs: readonly UsedInput[];
  readonly scope: string;
}

async function runInSandbox(
  plan: CodeRunPlan,
  run: SandboxedRun,
  signal: AbortSignal,
): Promise<PreparedRun> {
  const sandbox = await plan.sandboxes.create({
    image: plan.image,
    owner: CODE_RUN_OWNER,
    limits: CODE_RUN_SANDBOX_LIMITS,
    toolRoute: false,
  });

  const stop = new AbortController();
  const limit = new AbortController();

  const onStop = () => {
    stop.abort();
  };

  signal.addEventListener('abort', onStop, { once: true });
  void stopAtCallLimit(plan.clock, stop, limit.signal);

  try {
    const program = await runCodeProgram({
      sandbox,
      clock: plan.clock,
      language: run.input.language,
      program: run.input.program,
      files: run.files,
      stop,
    });

    return buildPreparedRun(run.scope, run.inputs, program);
  } finally {
    limit.abort();
    signal.removeEventListener('abort', onStop);

    await destroyQuietly(sandbox);
  }
}

async function stopAtCallLimit(
  clock: Clock,
  stop: AbortController,
  limit: AbortSignal,
): Promise<void> {
  await clock.sleep(CODE_RUN_LIMITS.callMs, limit);

  if (!limit.aborted) {
    stop.abort();
  }
}

// A sandbox that would not go keeps its owner label, so the next start's removal takes it.
async function destroyQuietly(sandbox: Sandbox): Promise<void> {
  try {
    await sandbox.destroy();
  } catch {
    // The owner label still names it for the removal at the next start.
  }
}
