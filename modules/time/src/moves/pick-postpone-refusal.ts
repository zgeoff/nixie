import type { PostponeRefusal } from '@heynixie/timers';
import { match } from 'ts-pattern';
import { z } from 'zod';
import { buildTimeReading } from '../build-time-reading.ts';
import { NO_NEXT_TIME, targetRefusalSchema } from './read-moved-timer.ts';

export const postponeRefusalSchema = z.strictObject({
  kind: z.enum([...targetRefusalSchema.shape.kind.options, 'past', 'not-later', 'too-far']),
  sentence: z.string(),
});

export type PostponeRefused = z.infer<typeof postponeRefusalSchema>;

// What to say of a time that the next one can't move to, with each time in the user's zone.
export function pickPostponeRefusal(refusal: PostponeRefusal, zone: string): PostponeRefused {
  return match(refusal)
    .with({ kind: 'not-pending' }, (): PostponeRefused => NO_NEXT_TIME)
    .with({ kind: 'past' }, (past) => ({
      kind: past.kind,
      sentence: 'That time has already passed. Pick a time in the future.',
    }))
    .with({ kind: 'not-later' }, (early) => ({
      kind: early.kind,
      sentence: `The next time is ${buildTimeReading(early.nextAtMs, zone).local}, and postponing holds it until a later time. Pick a time after it.`,
    }))
    .with({ kind: 'too-far' }, (late) => ({
      kind: late.kind,
      sentence: `The time after the next is ${buildTimeReading(late.followingAtMs, zone).local}, and the next one must come before it. Pick an earlier time, or use triggers_skip to drop the next time.`,
    }))
    .exhaustive();
}
