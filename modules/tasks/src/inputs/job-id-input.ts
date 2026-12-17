import { z } from 'zod';
import { jobIDField } from './job-id-field.ts';

export const jobIDInput = z.object({ jobID: jobIDField });
