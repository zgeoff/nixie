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

  // Lands on the job's slot at the top of the hour. A whole hour from a start past the half would make
  // the run more than half an hour late, and nixie skips one that late.
  const advanceToNextRun = () => {
    testHost.advanceClock(HOUR_MS - (testHost.clock.now() % HOUR_MS));
  };

  const waitForRuns = (taskID: string, count: number) =>
    waitFor(async () => {
      const entries = await readTranscript(`tasks/${taskID}`);

      const ended = entries.filter((entry) => entry.kind === 'turn-ended').length;

      invariant(ended === count, `the job has ended ${String(ended)} runs`);
    });

  return {
    you,
    usedModels: testHost.usedModels,
    readRequests: (name: string) => requests.filter((request) => request.system.includes(name)),
    readModels: (name: string) =>
      requests.flatMap((request, index) =>
        request.system.includes(name) ? [testHost.usedModels[index]] : [],
      ),
    readTranscript,

    // Schedules an hourly job, and returns the ID of its task.
    schedule: async (
      name: string,
      context: 'fresh' | 'continuing',
      tools: readonly string[] = ['time_now'],
    ) => {
      const job = await you.act('tasks.schedule', {
        name,
        brief: 'Count them.',
        tools: [...tools],
        schedule: { repeat: { frequency: 'hourly' } },
        context,
      });

      const listed = await you.act('tasks.jobs', {});

      invariant(job.kind === 'done' && listed.kind === 'done', 'the job is scheduled');

      const taskID = listed.value.jobs[0]?.taskID;

      invariant(taskID !== undefined, 'the job has a task');

      return taskID;
    },
    advanceToNextRun,
    waitForRuns,

    // Moves the clock past the job's next time, and waits until that run has ended.
    runJob: async (taskID: string, count: number) => {
      advanceToNextRun();

      await waitForRuns(taskID, count);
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
