import { z } from 'zod';

export const wakeField = z
  .boolean()
  .describe("false leaves the message for the task's next turn. Leave it out to wake the task.");
