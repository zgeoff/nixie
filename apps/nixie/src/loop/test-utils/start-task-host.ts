import type { ModelRequest } from '@heynixie/agent';
import type { ScriptedReply } from '@heynixie/agent/test-utils';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { startAssistantTestHost } from './start-assistant-test-host.ts';

const HOUR_MS = 3_600_000;

// The distribution on a scripted model, with what a test asks of tasks that differ from one another.
export async function startTaskHost(replies: readonly ScriptedReply[]) {
  const testHost = await startAssistantTestHost(replies);

  const you = testHost.nixie.you;
  const requests = testHost.scripted.requests;

  const readTranscript = async (threadID: string) => {
    const read = await you.act('agent.transcript', { threadID });

    invariant(read.kind === 'done', `the transcript read ended ${read.kind}`);

    return read.value;
  };

  return {
    you,
    usedModels: testHost.usedModels,
    readRequests: (name: string) => requests.filter((request) => request.system.includes(name)),
    readModels: (name: string) =>
      requests.flatMap((request, index) =>
        request.system.includes(name) ? [testHost.usedModels[index]] : [],
      ),
    readTranscript,

    // Moves the clock past the job's next time, and waits until that run has reported.
    runJob: async (taskID: string, count: number) => {
      testHost.advanceClock(HOUR_MS);

      await waitFor(async () => {
        const entries = await readTranscript(`tasks/${taskID}`);

        const ended = entries.filter((entry) => entry.kind === 'turn-ended').length;

        invariant(ended === count, `the job has ended ${String(ended)} runs`);
      });
    },
  };
}

// Every word the model read in a request.
export function readWords(request: ModelRequest | undefined): string {
  return JSON.stringify(request?.messages ?? []);
}

// Whether a request is the named task's, whose prompt carries the name.
export function isOf(name: string) {
  return (request: ModelRequest) => request.system.includes(name);
}
