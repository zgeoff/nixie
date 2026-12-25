import type { Clock } from '@zgeoff/std';
import type { TabReply } from '../browser/build-stop.ts';
import { buildStop } from '../browser/build-stop.ts';
import { readCappedOutput } from './read-capped-output.ts';

export interface ShellRun {
  readonly argv: readonly string[];
  readonly cwd: string;
  readonly env: Readonly<Record<string, string>>;
  readonly timeLimitMs: number;

  // of each of its two outputs
  readonly maxOutputBytes: number;
  readonly clock: Clock;

  // ends the command once nobody waits for it
  readonly signal: AbortSignal;
}

// Runs one command to its exit, or ends it at its time limit. The exit code is null for a command
// that the time limit or a signal ended.
export async function runShellCommand(run: ShellRun): Promise<TabReply> {
  if (run.signal.aborted) {
    return buildStop('failed');
  }

  const startedAtMs = run.clock.now();
  const state = { hasTimedOut: false };

  try {
    const child = Bun.spawn([...run.argv], {
      cwd: run.cwd,
      env: run.env,
      stdin: 'ignore',
      stdout: 'pipe',
      stderr: 'pipe',
    });

    const kill = (): void => {
      child.kill('SIGKILL');
    };

    const cancelLimit = run.clock.schedule(() => {
      state.hasTimedOut = true;

      kill();
    }, run.timeLimitMs);

    run.signal.addEventListener('abort', kill, { once: true });

    const [stdout, stderr] = await Promise.all([
      readCappedOutput(child.stdout, run.maxOutputBytes),
      readCappedOutput(child.stderr, run.maxOutputBytes),
    ]);

    const exitCode = await child.exited;

    cancelLimit();

    run.signal.removeEventListener('abort', kill);

    return {
      kind: 'ran',
      exitCode: child.signalCode === null ? exitCode : null,
      hasTimedOut: state.hasTimedOut,
      stdout,
      stderr,
      seconds: (run.clock.now() - startedAtMs) / 1000,
    };
  } catch {
    return buildStop('failed', { mayHaveActed: true });
  }
}
