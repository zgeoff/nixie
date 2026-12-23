import { constants } from 'node:os';
import type { TestExec, TestExecOutput, TestExit } from '@impz/testing';

// @impz/testing runs no command of its own, so this answers an exec by running it on the host,
// which is no isolation: tests on it prove the runtime's contract with impd, and the Docker
// runtime's tests prove isolation.
export async function runHostExec(run: TestExec): Promise<TestExit> {
  const child = Bun.spawn([...run.argv], {
    env: { PATH: process.env['PATH'] ?? '/usr/bin:/bin', ...run.env },
    ...(run.cwd === null ? {} : { cwd: run.cwd }),
    stdin: 'pipe',
    stdout: 'pipe',
    stderr: 'pipe',
    detached: true,
  });

  run.onSignal((signal) => {
    sendGroupSignal(child.pid, signal);
  });

  // fires when the exec's connection closes, which the test impd does at its stop
  run.closed.addEventListener('abort', () => {
    sendGroupSignal(child.pid, 'SIGKILL');
  });

  void writeInput(run.stdin, child.stdin);

  await Promise.all([
    writeOutput(child.stdout, run.stdout),
    writeOutput(child.stderr, run.stderr),
    child.exited,
  ]);

  return child.signalCode === null
    ? { code: child.exitCode ?? 0 }
    : { code: 0, signal: toSignalNumber(child.signalCode) };
}

function sendGroupSignal(pid: number, signal: number | NodeJS.Signals): void {
  try {
    process.kill(-pid, signal);
  } catch {
    // the group has already ended
  }
}

async function writeInput(input: ReadableStream<Uint8Array>, stdin: Bun.FileSink): Promise<void> {
  try {
    for await (const chunk of input) {
      await stdin.write(chunk);
      await stdin.flush();
    }

    await stdin.end();
  } catch {
    // the command ended before it read all of its input
  }
}

async function writeOutput(
  source: ReadableStream<Uint8Array>,
  output: TestExecOutput,
): Promise<void> {
  for await (const chunk of source) {
    output.write(chunk);
  }
}

function toSignalNumber(signal: number | NodeJS.Signals): number {
  return typeof signal === 'number' ? signal : constants.signals[signal];
}
