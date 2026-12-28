import { z } from 'zod';

const useLimit = z.object({ type: z.string(), in: z.array(z.string()) });

// The only things of each type that work may use, as an event and a row keep them.
export const useLimitsSchema = z.array(useLimit);
