import { z } from 'zod';

const limits = z.object({ vcpus: z.number(), memoryMiB: z.number(), diskMiB: z.number() });
const hosts = z.array(z.string()).readonly();
const network = z.union([z.enum(['none', 'public']), z.object({ hosts })]);

export const SANDBOX_SCHEMAS = {
  spec: z.object({ image: z.string(), limits, network }),
  began: z.object({
    kind: z.string(),
    key: z.string().nullable(),
    spec: z.string(),
    matters: z.boolean(),
  }),

  // The sandbox whose place it takes, which leaves in the same step.
  ready: z.object({ replaces: z.string().nullable() }),
};
