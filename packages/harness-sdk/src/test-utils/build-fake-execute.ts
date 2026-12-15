import type { Execute, ExecuteRequest, IndexEntry, Run } from '@heynixie/core';

interface ReceivedProgram {
  code: string;
  aborted: boolean;
}

// An execute that answers each program with the next run from the list, and records each call.
// Each answer waits for release, which the fake gives at once unless a test holds it.
export function buildFakeExecute(index: IndexEntry[], runs: Run[]) {
  const received: ReceivedProgram[] = [];
  const queue = [...runs];
  const started = Promise.withResolvers<undefined>();
  const release = Promise.withResolvers<undefined>();
  const held = { value: false };

  const answer = async (request: ExecuteRequest, signal?: AbortSignal): Promise<Run> => {
    received.push({ code: request.code, aborted: signal?.aborted ?? false });
    started.resolve(undefined);

    if (held.value) {
      await Promise.race([release.promise, waitForAbort(signal)]);
    }

    return queue.shift() ?? { kind: 'stopped', steps: [], reason: 'fake has no more runs' };
  };

  const execute: Execute = Object.assign(answer, { index });

  return {
    execute,
    received,
    started: started.promise,
    hold: () => {
      held.value = true;
    },
    release: () => {
      release.resolve(undefined);
    },
  };
}

function waitForAbort(signal: AbortSignal | undefined): Promise<undefined> {
  const waiting = Promise.withResolvers<undefined>();

  if (signal?.aborted === true) {
    waiting.resolve(undefined);
  }

  signal?.addEventListener(
    'abort',
    () => {
      waiting.resolve(undefined);
    },
    { once: true },
  );

  return waiting.promise;
}
