import { parseStored } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import { z } from 'zod';
import { timerEventKinds } from '../constants.ts';
import type {
  TimerCancelledPayload,
  TimerDeferredPayload,
  TimerFailedPayload,
  TimerFiredPayload,
  TimerSetPayload,
} from '../types.ts';
import { parseTimerSetPayload } from './parse-timer-set-payload.ts';

const storedCancelled = z.object({ key: z.string(), setEventID: z.string() });

const storedDeferred = z.object({
  key: z.string(),
  setEventID: z.string(),
  attempt: z.int(),
  reason: z.string(),
  retryAtMs: z.int(),
});

const storedFailed = z.object({
  key: z.string(),
  setEventID: z.string(),
  attempt: z.int(),
  error: z.string(),
  retryAtMs: z.int(),
});

const storedFired = z.object({ key: z.string(), setEventID: z.string(), attempt: z.int() });

type Kinds = typeof timerEventKinds;

export type TimerEvent =
  | { readonly kind: Kinds['set']; readonly payload: TimerSetPayload }
  | { readonly kind: Kinds['cancelled']; readonly payload: TimerCancelledPayload }
  | { readonly kind: Kinds['deferred']; readonly payload: TimerDeferredPayload }
  | { readonly kind: Kinds['failed']; readonly payload: TimerFailedPayload }
  | { readonly kind: Kinds['fired']; readonly payload: TimerFiredPayload };

// The one reader of each event of a timer, in every shape a kept store holds. It throws
// UnreadableEventError for one that doesn't fit.
export function parseTimerEvent(kind: string, payload: unknown): TimerEvent {
  return match(kind)
    .returnType<TimerEvent>()
    .with(timerEventKinds.set, (named) => ({
      kind: named,
      payload: parseTimerSetPayload(payload),
    }))
    .with(timerEventKinds.cancelled, (named) => ({
      kind: named,
      payload: parseStored(named, storedCancelled, payload),
    }))
    .with(timerEventKinds.deferred, (named) => ({
      kind: named,
      payload: parseStored(named, storedDeferred, payload),
    }))
    .with(timerEventKinds.failed, (named) => ({
      kind: named,
      payload: parseStored(named, storedFailed, payload),
    }))
    .with(timerEventKinds.fired, (named) => ({
      kind: named,
      payload: parseStored(named, storedFired, payload),
    }))
    .otherwise(() => {
      throw new Error(`${kind} is not a timer's event kind`);
    });
}
