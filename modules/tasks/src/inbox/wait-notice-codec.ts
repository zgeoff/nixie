import { defineRecordCodec } from '@heynixie/log/records';
import { z } from 'zod';

// The task waited from `sinceMs` to `untilMs` for a hold that a feature put on it. The model names
// the notice by its short ID. It holds no route and no dollar figure, because the model never reads
// either.
export const waitNoticeCodec = defineRecordCodec(
  'spend.wait_notice',
  z.object({ shortID: z.string(), taskID: z.string(), sinceMs: z.number(), untilMs: z.number() }),
);
