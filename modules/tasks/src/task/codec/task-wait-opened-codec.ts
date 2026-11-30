import { defineRecordCodec } from '@heynixie/log/records';
import { z } from 'zod';

// A step opened a wait on a proposal that its task raised, on the task's thread. The wait ends when
// the proposal settles, and so when the task stops, finishes, fails or closes.
export const taskWaitOpenedCodec = defineRecordCodec(
  'task.wait_opened',
  z.object({
    waitID: z.string(),
    taskID: z.string(),
    proposalID: z.string(),
  }),
);
