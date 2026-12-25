import { z } from 'zod';

const placed = z.object({ operation: z.string(), area: z.string(), name: z.string() });

// The functions of a script, as its first step fixed them. A script from before a function had a name of
// its own keeps the names of the operations alone.
export const storedFunctions = z.array(z.union([z.string(), placed]));
