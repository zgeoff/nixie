import { field } from '@heynixie/kernel';
import { z } from 'zod';

// Some names of a longer list, and how many more there are.
export const toolNamesSchema = z.object({
  named: z.array(field.outsideText()),
  more: z.int().min(0),
});
