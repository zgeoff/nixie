import { z } from 'zod';
import { taskIDField } from './task-id-field.ts';

export const raiseLimitsInput = z.object({
  taskID: taskIDField,
  turns: z.int().positive().optional().describe('The new most model turns the run may take.'),
  dollars: z.number().positive().optional().describe('The new most US dollars the run may spend.'),
});
