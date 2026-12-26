import { parseStored } from '@heynixie/events';
import { z } from 'zod';
import { NOTICE_GONE } from './constants.ts';

const clears = {
  'kernel.notice-queued': z.object({
    actionID: z.string(),

    // Absent when the notice was due as it was written.
    dueAtMs: z.number().exactOptional(),
  }),
  'kernel.notice-waiting': z.object({ attempts: z.number(), nextAttemptAtMs: z.number() }),
  'kernel.notice-delivered': z.object({ attempts: z.number() }),
  'kernel.notice-dropped': z.object({ reason: z.literal(NOTICE_GONE) }),
};

export type NoticeClears = {
  readonly [Kind in keyof typeof clears]: z.output<(typeof clears)[Kind]>;
};

const readers: { readonly [Kind in keyof NoticeClears]: z.ZodType<NoticeClears[Kind]> } = clears;

// The one reader of the clear fields of each notice event.
export function parseNoticeClear<Kind extends keyof NoticeClears>(
  kind: Kind,
  clear: unknown,
): NoticeClears[Kind] {
  return parseStored(kind, readers[kind], clear);
}
