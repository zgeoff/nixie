import { z } from 'zod';

const limits = z.object({ vcpus: z.number(), memoryMiB: z.number(), diskMiB: z.number() });
const hosts = z.array(z.string()).readonly();
const network = z.union([z.enum(['none', 'public']), z.object({ hosts })]);
const spec = z.object({ image: z.string(), limits, network });

export const SANDBOX_SCHEMAS = {
  spec,
  began: z.object({
    kind: z.string(),
    key: z.string().nullable(),

    // The spec as JSON text, checked here so that one nothing can read names its event.
    spec: z.string().refine((text) => spec.safeParse(parseText(text)).success),
    matters: z.boolean(),
  }),

  // The sandbox whose place it takes, which leaves in the same step.
  ready: z.object({ replaces: z.string().nullable() }),
};

function parseText(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}
