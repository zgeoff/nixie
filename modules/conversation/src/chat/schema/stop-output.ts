import { z } from 'zod';

export const stopOutput = z.object({ stopped: z.array(z.string()) });
