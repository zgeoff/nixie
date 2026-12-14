import { z } from 'zod';

export const callTaskOptionsSchema = z.object({
  callID: z.string(),
  native: z.literal(true).exactOptional(),
});

export type CallTaskOptions = z.infer<typeof callTaskOptionsSchema>;

export const callRunnerKey = 'call';
