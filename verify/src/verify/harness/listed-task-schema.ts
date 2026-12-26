import { z } from 'zod';

export const listedTaskSchema = z.strictObject({
  taskID: z.string(),
  name: z.string(),
  state: z.string(),

  // the kind of each event about the task or on its threads, oldest first
  records: z.array(z.string()),
});
