import { z } from 'zod';

// Replay uses the names the script saw on its first step, even after a tool changes names.
export const storedFunctions = z.array(
  z.object({ operation: z.string(), area: z.string(), name: z.string() }),
);
