import { untilConventions } from '@heynixie/prompts';
import { z } from 'zod';

// The end-time rules come word for word from the conventions that the content checker reads, so the
// assistant and the checker work out the same end time.
const untilPattern = String.raw`^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$`;

export const untilInputSchema = z
  .string()
  .regex(new RegExp(untilPattern, 'u'))
  .describe(
    'When the fact stops being true, as an ISO time with an offset, such as ' +
      '2026-10-19T23:59:59+01:00. The item lapses on its own then, and the quote must back the ' +
      `time too. ${untilConventions}`,
  );
