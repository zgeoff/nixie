import type { Closable, Life, Server, StopReport } from './types.ts';

type StartupResult<T> =
  | { kind: 'ready'; value: T }
  | { kind: 'aborted'; error: unknown }
  | { kind: 'failed'; error: unknown };

// Runs startup, owns every resource it takes, and closes them on stop or a failed startup:
// it stops admitting work, signals cancellation, waits for startup and admitted work to settle,
// then closes resources in reverse order and reports every error.
export function host<T>(start: (life: Life) => Promise<T>): Server<T> {
  const controller = new AbortController();

  const held: Closable[] = [];

  const admitted = new Set<Promise<unknown>>();

  let admitting = true;
  let stopping: Promise<StopReport> | undefined;
  let startup: StartupResult<T> | undefined;

  const life: Life = {
    signal: controller.signal,
    async take(open) {
      controller.signal.throwIfAborted();

      const resource = await open(controller.signal);

      held.push(resource);
      controller.signal.throwIfAborted();

      return resource;
    },
    async run(work) {
      if (!admitting) {
        throw new Error('host is stopping');
      }

      const task = runAdmitted(work, controller.signal);

      admitted.add(task);

      try {
        return await task;
      } finally {
        admitted.delete(task);
      }
    },
  };

  const installation = runStartup(start, life, controller.signal);

  const shutDown = async (): Promise<StopReport> => {
    admitting = false;

    controller.abort();

    startup = await installation;

    await Promise.allSettled(admitted);

    const cleanupErrors: unknown[] = [];

    for (const resource of held.toReversed()) {
      try {
        await resource.close();
      } catch (error) {
        cleanupErrors.push(error);
      }
    }

    if (startup.kind === 'failed') {
      return { ok: false, startupError: startup.error, cleanupErrors };
    }

    return { ok: cleanupErrors.length === 0, cleanupErrors };
  };

  const stop = (): Promise<StopReport> => {
    stopping ??= shutDown();

    return stopping;
  };

  const ready = readReady(installation, stop);

  // a caller that only stops the server never reads ready, so its rejection must not go unhandled
  void ignoreRejection(ready);

  return { ready, stop };
}

async function runAdmitted<T>(
  work: (signal: AbortSignal) => Promise<T>,
  signal: AbortSignal,
): Promise<T> {
  await Promise.resolve();

  return await work(signal);
}

async function runStartup<T>(
  start: (life: Life) => Promise<T>,
  life: Life,
  signal: AbortSignal,
): Promise<StartupResult<T>> {
  await Promise.resolve();

  try {
    return { kind: 'ready', value: await start(life) };
  } catch (error) {
    // a stop during startup aborts it on purpose, which is no startup failure
    const aborted = signal.aborted && error === signal.reason;

    return aborted ? { kind: 'aborted', error } : { kind: 'failed', error };
  }
}

async function readReady<T>(
  installation: Promise<StartupResult<T>>,
  stop: () => Promise<StopReport>,
): Promise<T> {
  const startup = await installation;

  if (startup.kind === 'ready') {
    return startup.value;
  }

  await stop();

  throw startup.error;
}

async function ignoreRejection(promise: Promise<unknown>): Promise<void> {
  try {
    await promise;
  } catch {
    // the caller reads the error from ready or from the stop report
  }
}
