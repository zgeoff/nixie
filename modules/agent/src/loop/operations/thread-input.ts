import { z } from 'zod';

export const THREAD_INPUT = z
  .string()
  .min(1, 'set threadID to the thread, such as conversation')
  .describe('The thread, such as conversation.');
