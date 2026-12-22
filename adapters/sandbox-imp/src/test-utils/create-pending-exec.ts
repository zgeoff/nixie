import { ignoreRejection } from '@zgeoff/std';
import type { ImpExec } from '../types';

export function createPendingExec(
  wait: Promise<void>,
  start: () => ImpExec | Promise<ImpExec>,
): ImpExec {
  const starting = startAfter(wait, start);

  const stdout = new TransformStream<Uint8Array, Uint8Array>();
  const stderr = new TransformStream<Uint8Array, Uint8Array>();

  const started = waitForStarted(starting);
  const exit = waitForExit(starting);

  ignoreRejection(started, 'whoever waits for the start gets the failure');
  ignoreRejection(exit, 'whoever waits for the exit gets the failure');

  ignoreRejection(
    startOutput(starting, 'stdout', stdout.writable),
    'a failed output aborts its stream',
  );

  ignoreRejection(
    startOutput(starting, 'stderr', stderr.writable),
    'a failed output aborts its stream',
  );

  return {
    started,
    stdout: stdout.readable,
    stderr: stderr.readable,
    write: async (data) => {
      const exec = await starting;

      await exec.write(data);
    },
    closeStdin: async () => {
      const exec = await starting;

      await exec.closeStdin();
    },
    sendSignal: (signal) => {
      ignoreRejection(
        sendSignalOnStart(starting, signal),
        'an exec that never starts takes no signal',
      );
    },
    close: () => {
      ignoreRejection(stopOnStart(starting), 'an exec that never starts has nothing to close');
    },
    exit,
  };
}

async function startAfter(
  wait: Promise<void>,
  start: () => ImpExec | Promise<ImpExec>,
): Promise<ImpExec> {
  await wait;

  return start();
}

async function waitForStarted(starting: Promise<ImpExec>): Promise<unknown> {
  const exec = await starting;

  return exec.started;
}

async function waitForExit(starting: Promise<ImpExec>): ImpExec['exit'] {
  const exec = await starting;

  return exec.exit;
}

async function startOutput(
  starting: Promise<ImpExec>,
  channel: 'stdout' | 'stderr',
  writable: WritableStream<Uint8Array>,
): Promise<void> {
  try {
    const exec = await starting;

    await exec[channel].pipeTo(writable);
  } catch (error) {
    await stopOutput(writable, error);
  }
}

async function stopOutput(writable: WritableStream<Uint8Array>, error: unknown): Promise<void> {
  try {
    await writable.abort(error);
  } catch {}
}

async function sendSignalOnStart(starting: Promise<ImpExec>, signal: string): Promise<void> {
  try {
    const exec = await starting;

    exec.sendSignal(signal);
  } catch {}
}

async function stopOnStart(starting: Promise<ImpExec>): Promise<void> {
  try {
    const exec = await starting;

    exec.close();
  } catch {}
}
