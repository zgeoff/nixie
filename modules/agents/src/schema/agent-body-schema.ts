import { z } from 'zod';

// One stored version of an agent. It holds no limit on length, so a later, lower limit never makes
// a stored agent unreadable.
export const agentBodySchema = z.object({
  name: z.string(),
  persona: z.string().nullable(),
  instructions: z.string().nullable(),
  model: z.string().nullable(),
  sharedMemory: z.boolean(),

  // The operations the user approved, by name.
  operations: z.array(z.string()).readonly(),
});

export type AgentBody = z.infer<typeof agentBodySchema>;
