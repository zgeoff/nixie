import type { WireActionResult } from '@heynixie/contract';
import { z } from 'zod';

interface EndedAct {
  readonly operation: string;

  // What an earlier try under the same key became, or null when none began.
  readonly foundBefore: object | null;
  readonly result: WireActionResult;
}

const answered = z.object({
  kind: z.literal('answered'),
  result: z.object({ kind: z.enum(['done', 'sending', 'sent']) }),
});

// Whether the act newly did what was asked, which alone opens a window after its tap. An answer to a
// card did so only when the action behind the card went through: one that was held, or came for a card
// that had changed or closed, did nothing yet.
export function isNewAndDone(act: EndedAct): boolean {
  const result = act.result;

  if (act.foundBefore !== null) {
    return false;
  }

  if (act.operation === 'kernel.answer') {
    return result.kind === 'done' && answered.safeParse(result.value).success;
  }

  return result.kind === 'done' || result.kind === 'sending' || result.kind === 'sent';
}
