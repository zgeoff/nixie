import type { AttemptContext } from '@heynixie/kernel';
import { z } from 'zod';
import type { FillIntent, PageView, VaultScope } from '../types.ts';
import { runFillAttempt } from './run-fill-attempt.ts';
import type { FillAttempt, FillParts } from './run-fill-attempt.ts';

// Which entry goes into which page, and never a value.
const fillIntent: z.ZodType<FillIntent> = z.object({
  purpose: z.enum(['sign-in', 'sign-up', 'change-password']),
  viewID: z.string(),
  submit: z.string(),
  entryID: z.string(),

  // The entry as it was approved. Another version is typed nowhere.
  version: z.int(),
  desktop: z.object({ type: z.string(), id: z.string() }),
});

// How each fill goes out: once, in the lane of the desktop, so it never types while an act of the
// browser is under way. The caller waits past the limit, so it hears the status or that none came.
export function buildFillSend<View extends PageView>(parts: FillParts<View>) {
  return {
    intent: fillIntent,
    lane: (intent: FillIntent) => ({ name: intent.desktop, atOnce: 1 }),
    retry: { kind: 'never' as const },
    tries: () => 1,
    whenUnknown: 'fail' as const,
    timeLimitMs: 60_000,
    waitMs: 70_000,
    attempt: (intent: FillIntent, context: AttemptContext<VaultScope>): Promise<FillAttempt> =>
      runFillAttempt(parts, intent, context),
  };
}
