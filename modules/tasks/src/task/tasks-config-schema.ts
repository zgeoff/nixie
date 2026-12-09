import { z } from 'zod';

export interface TasksConfig {
  readonly runners: number;
  readonly startedClaimLoops: number;

  // one call runs at a time, so one loop claims the call's turns
  readonly callClaimLoops: number;
  readonly messaging: { readonly hopLimit: number };
}

const messagingSchema = z.strictObject({ hopLimit: z.int().positive().default(20) });

export const tasksConfigSchema = z
  .strictObject({
    runners: z.number().int().positive().default(3),
    startedClaimLoops: z.number().int().positive().default(2),
    callClaimLoops: z.number().int().positive().default(1),
    messaging: messagingSchema.default({ hopLimit: 20 }),

    // A config written for a release with workers still sets this key. The load refuses it with a
    // sentence, where a strict schema would drop an unknown key with only a warning.
    workerRuns: z
      .never({
        error: 'nixie has no workers, and a started task does their job, so remove this key',
      })
      .optional(),
  })
  .transform((config): TasksConfig => ({
    runners: config.runners,
    startedClaimLoops: config.startedClaimLoops,
    callClaimLoops: config.callClaimLoops,
    messaging: { hopLimit: config.messaging.hopLimit },
  }));
