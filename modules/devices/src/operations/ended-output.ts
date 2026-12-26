import { field } from '@heynixie/kernel';
import { z } from 'zod';

// The devices that were signed out, by name. A name that can't be read is null.
export const endedOutput = z.object({ ended: z.array(field.ownerText().nullable()) });
