import type { JsonObject } from '@heynixie/kernel';
import { z } from 'zod';

export const jsonObjectSchema: z.ZodType<JsonObject> = z.record(z.string(), z.json());
