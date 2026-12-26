import type { WireActionResult } from '@heynixie/contract';
import { z } from 'zod';

const detailSchema = z.object({ level: z.enum(['recent', 'every-time']) });
const reasonSchema = z.object({ detail: detailSchema });

const denied = z.object({
  kind: z.literal('denied'),
  canRetry: z.literal(true),
  reason: reasonSchema,
});

// An answer to a card ends done around what became of the action it answers.
const answeredDenied = z.object({ kind: z.literal('not-run'), result: denied });

// The tap that would lift what refused the act, or null when no tap would.
export function pickNeededTap(
  operation: string,
  result: WireActionResult,
): 'recent' | 'every-time' | null {
  const own = denied.safeParse(result);

  if (own.success) {
    return own.data.reason.detail.level;
  }

  const answered =
    operation === 'kernel.answer' && result.kind === 'done'
      ? answeredDenied.safeParse(result.value)
      : null;

  return answered?.success === true ? answered.data.result.reason.detail.level : null;
}
