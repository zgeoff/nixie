import { z } from 'zod';
import { taskIDField } from './task-id-field.ts';

export const taskIDInput = z.object({ taskID: taskIDField });
