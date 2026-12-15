import type { Execute, ExecuteRequest, IndexEntry, Run } from '@heynixie/core';

interface ReceivedProgram {
  code: string;
  aborted: boolean;
}

// An execute that answers each program with the next run from the list, and records each call.
export function buildFakeExecute(index: IndexEntry[], runs: Run[]) {
  const received: ReceivedProgram[] = [];
  const queue = [...runs];

  const answer = (request: ExecuteRequest, signal?: AbortSignal): Promise<Run> => {
    received.push({ code: request.code, aborted: signal?.aborted ?? false });

    return Promise.resolve(
      queue.shift() ?? { kind: 'stopped', steps: [], reason: 'fake has no more runs' },
    );
  };

  const execute: Execute = Object.assign(answer, { index });

  return { execute, received };
}
