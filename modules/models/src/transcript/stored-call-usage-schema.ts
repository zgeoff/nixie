import { modelCallUsageSchema } from '@heynixie/wire/loop';
import { z } from 'zod';

// A call's usage as a record stores it. A stored payload holds no undefined field, so the
// reasoning tokens are absent or a count.
export const storedCallUsageSchema = modelCallUsageSchema
  .unwrap()
  .extend({ reasoningTokens: z.int().nonnegative().exactOptional() });
