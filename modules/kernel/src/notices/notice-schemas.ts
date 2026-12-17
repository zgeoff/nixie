import { z } from 'zod';

// The one reason a dropped notice records in clear.
export const NOTICE_GONE = 'the action is gone';

export const NOTICE_SCHEMAS = {
  queuedClear: z.object({ actionID: z.string() }),
  waitingClear: z.object({ attempts: z.number(), nextAttemptAtMs: z.number() }),
  deliveredClear: z.object({ attempts: z.number() }),
  droppedClear: z.object({ reason: z.literal(NOTICE_GONE) }),
};
