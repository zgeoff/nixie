import { GUEST_TOOL_PORT } from '@heynixie/sandbox';
import { REPLAY_SLOTS } from '../constants.ts';
import { parseReplayJob } from '../protocol/parse-replay-job.ts';
import type { DoneJob, ReplayJob, WorkRequest } from '../protocol/types.ts';
import { runChild } from './run-child.ts';

// Asks the host for work until the host says that another program took its place, or closes stdin, as
// it does when it ends.
export async function runProgram(opening: string): Promise<void> {
  const slots = Array.from({ length: REPLAY_SLOTS }, () => runSlot(opening));

  await Promise.race([Promise.all(slots), Bun.stdin.text()]);
}

const FIRST_RETRY_MS = 50;
const LONGEST_RETRY_MS = 1000;

async function runSlot(opening: string): Promise<void> {
  let done: DoneJob | null = null;
  let retryMs = FIRST_RETRY_MS;

  while (true) {
    const answer = await readWork({ opening, done });

    if (answer === 'replaced') {
      return;
    }

    if (answer === 'unanswered') {
      // The sandbox slept, or the host is away, so what came of the job goes with the next request.
      await Bun.sleep(retryMs);

      retryMs = Math.min(retryMs * 2, LONGEST_RETRY_MS);
      continue;
    }

    retryMs = FIRST_RETRY_MS;
    done = answer === null ? null : { jobID: answer.jobID, next: await runChild(answer) };
  }
}

const WORK_URL = `http://127.0.0.1:${String(GUEST_TOOL_PORT)}/`;

async function readWork(asked: WorkRequest): Promise<ReplayJob | 'replaced' | 'unanswered' | null> {
  try {
    const response = await fetch(WORK_URL, { method: 'POST', body: JSON.stringify(asked) });

    if (response.status === 410) {
      return 'replaced';
    }

    if (response.status === 204) {
      return null;
    }

    if (!response.ok) {
      return 'unanswered';
    }

    const text = await response.text();

    return parseReplayJob(text);
  } catch {
    return 'unanswered';
  }
}
