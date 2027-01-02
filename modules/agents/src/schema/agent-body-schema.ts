import { z } from 'zod';

const accountSchema = z.strictObject({ type: z.string(), id: z.string() });

// One stored version of an agent. It holds no limit on length, so a later, lower limit never makes
// a stored agent unreadable.
export const agentBodySchema = z.object({
  name: z.string(),
  persona: z.string().nullable(),
  instructions: z.string().nullable(),
  model: z.string().nullable(),
  sharedMemory: z.boolean(),
  accounts: z.array(accountSchema).readonly().optional(),
  skills: z.array(z.string()).readonly().optional(),
  places: z.array(z.string()).readonly().optional(),

  // The operations the user approved, by name.
  withheldOperations: z.array(z.string()).readonly().optional(),
  operations: z.array(z.string()).readonly(),
  usesDefaultTools: z.literal(true).optional(),
});

export type AgentBody = z.infer<typeof agentBodySchema>;
