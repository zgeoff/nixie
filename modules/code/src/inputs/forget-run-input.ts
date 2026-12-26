import { field } from '@heynixie/kernel';
import { z } from 'zod';
import { RUN_SUBJECT_TYPE } from '../constants.ts';

export const forgetRunInput = z.strictObject(
  { run: field.id(RUN_SUBJECT_TYPE).describe("The code run's ID.") },
  { error: "send { run } with a code run's ID" },
);
