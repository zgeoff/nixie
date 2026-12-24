import { z } from 'zod';

export const versionOutput = z.strictObject({ version: z.int() });
