import { defineRecordCodec } from '@heynixie/log/records';
import { z } from 'zod';
import { taskStateSchema } from './task-state-schema';

const sequenceSchema = z.int().nonnegative();

export const taskStepErroredCodec = defineRecordCodec(
  'task.step_errored',
  z.object({
    taskID: z.string(),
    stepKey: z.string().exactOptional(),
    nextState: taskStateSchema,
    errors: z.int(),
    errorLimit: z.int().exactOptional(),
    reason: z.string().exactOptional(),
    cause: z.string().exactOptional(),

    // the sequences of the records the step refused, which only the host writes
    refused: z.array(sequenceSchema).exactOptional(),
    claimableAt: z.number(),
  }),
);
