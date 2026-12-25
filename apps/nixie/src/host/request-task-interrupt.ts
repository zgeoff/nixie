import type { HostAction, HostActionAnswer } from '@heynixie/contract/host';
import type { LongHostAnswer } from '@heynixie/local-server';
import { z } from 'zod';

type RequestAction = (action: HostAction) => Promise<LongHostAnswer<HostActionAnswer>>;

// null before the task's first start
const taskSchema = z.object({ threadID: z.string().nullable() });
const outcomeSchema = z.object({ kind: z.enum(['interrupted', 'idle']) });

const NOT_WORKING = {
  kind: 'answered',
  answer: {
    kind: 'refused',
    reason: 'not-working',
    detail: "The task isn't working now, so there is nothing to interrupt.",
  },
} as const;

// Reads the task for the thread that works now, because each task run of a one-off has its own, and
// ends the turn there. An answer to the read that names no thread is the answer to the command.
export async function requestTaskInterrupt(
  requestAction: RequestAction,
  readAction: HostAction,
): Promise<LongHostAnswer<HostActionAnswer>> {
  const read = await requestAction(readAction);

  if (read.kind !== 'answered' || read.answer.kind !== 'done') {
    return read;
  }

  const threadID = taskSchema.parse(read.answer.value).threadID;

  if (threadID === null) {
    return NOT_WORKING;
  }

  const ended = await requestAction({ operation: 'agent.interrupt', input: { threadID } });

  if (ended.kind !== 'answered' || ended.answer.kind !== 'done') {
    return ended;
  }

  return outcomeSchema.parse(ended.answer.value).kind === 'idle' ? NOT_WORKING : ended;
}
