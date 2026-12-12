import { z } from 'zod';

// The search's result: the names of the tools it loads, which its result message holds as loads.
export const toolSearchResultSchema = z.strictObject({ tools: z.array(z.string()) });
