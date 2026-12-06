import { z } from 'zod';

// The `related` field of a result, for the output schema of a tool that looks memory up.
export const relatedMemoryOutput = z
  .array(z.strictObject({ shortID: z.string(), text: z.string() }))
  .describe(
    'active memory items that match the call, each with its short ID and text; absent when none match',
  );
