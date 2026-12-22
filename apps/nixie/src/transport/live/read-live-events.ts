// oxlint-disable new-cap -- oRPC names a procedure's typed errors by their upper-case codes
import type { WireLiveEvent } from '@heynixie/contract';
import { withEventMeta } from '@orpc/server';
import type { Caller, EventEnvelope, TransportPorts } from '../types.ts';
import type { LiveHub } from './create-live-hub.ts';
import { toWireEvent } from './to-wire-event.ts';

export interface FollowRequest {
  readonly caller: Caller;
  readonly afterSeq: number | null;
  readonly previews: boolean;
  readonly signal: AbortSignal;
}

interface FollowErrors {
  readonly UNAUTHORIZED: () => Error;
  readonly STOPPED: () => Error;
  readonly NOT_FOUND: () => Error;
}

// Joins the hub before the first read, so nothing that commits after opened is missed. Every event
// after the cursor comes in seq order, with its seq as the stream's event ID. No action runs on this
// path, so following leaves nothing in activity.
export async function* readLiveEvents(
  ports: TransportPorts,
  hub: LiveHub,
  follow: FollowRequest,
  errors: FollowErrors,
): AsyncGenerator<WireLiveEvent> {
  const subscription = hub.subscribe(follow.previews, follow.caller);

  const stop = new AbortController();

  const onAbort = () => {
    stop.abort();
  };

  follow.signal.addEventListener('abort', onAbort, { once: true });

  try {
    const headSeq = await ports.readHeadSeq();

    if (follow.afterSeq !== null && follow.afterSeq > headSeq) {
      throw errors.NOT_FOUND();
    }

    const log = ports.you.follow(follow.afterSeq ?? headSeq, stop.signal);
    const events = log[Symbol.asyncIterator]();
    let next: Promise<IteratorResult<EventEnvelope>> | null = null;
    let checkedAtMs = ports.clock.now();
    const retryWait = follow.previews ? await ports.readRetryWait() : null;

    yield { kind: 'opened', headSeq };

    if (retryWait !== null) {
      yield { kind: 'preview', preview: retryWait };
    }

    while (!stop.signal.aborted) {
      yield* subscription.take();

      if (subscription.isEnded()) {
        throw errors.UNAUTHORIZED();
      }

      next ??= readNext(events);

      const dueInMs = checkedAtMs + ports.sessionRecheckMs - ports.clock.now();

      const woken = await waitForWake(
        next,
        subscription.wait,
        (signal) => ports.clock.sleep(Math.max(dueInMs, 0), signal),
        stop.signal,
      );

      if (woken.kind === 'event') {
        next = null;

        if (woken.result.done === true) {
          return;
        }

        const event = { kind: 'event', event: toWireEvent(woken.result.value) } as const;

        yield withEventMeta(event, { id: String(event.event.seq) });
      }

      if (ports.clock.now() - checkedAtMs >= ports.sessionRecheckMs) {
        checkedAtMs = ports.clock.now();

        const checked = await ports.sessions.check(follow.caller.token);

        if (checked.kind === 'refused') {
          throw errors.UNAUTHORIZED();
        }

        if (checked.kind === 'stopped') {
          throw errors.STOPPED();
        }

        if (checked.kind === 'failed') {
          ports.printFailure(`a session check failed: ${checked.reason}`);
        }
      }
    }
  } finally {
    follow.signal.removeEventListener('abort', onAbort);
    stop.abort();
    subscription.leave();
  }
}

// Asks the log for one event only once the last one was sent, so a slow client from an early cursor
// holds at most one event in memory. A rejection is held until the stream awaits it, then thrown.
function readNext(events: AsyncIterator<EventEnvelope>): Promise<IteratorResult<EventEnvelope>> {
  const next = events.next();

  void waitForSettled(next);

  return next;
}

async function waitForSettled(promise: Promise<unknown>): Promise<void> {
  try {
    await promise;
  } catch {
    // The stream awaits the same promise and throws the rejection there.
  }
}

type Woken =
  | { readonly kind: 'event'; readonly result: IteratorResult<EventEnvelope> }
  | { readonly kind: 'woken' };

async function waitForWake(
  next: Promise<IteratorResult<EventEnvelope>>,
  waitForPreview: (signal: AbortSignal) => Promise<void>,
  waitForRecheck: (signal: AbortSignal) => Promise<void>,
  signal: AbortSignal,
): Promise<Woken> {
  const done = new AbortController();

  const onAbort = () => {
    done.abort();
  };

  signal.addEventListener('abort', onAbort, { once: true });

  const woken: Woken = { kind: 'woken' };

  try {
    return await Promise.race([
      next.then((result): Woken => ({ kind: 'event', result })),
      waitForPreview(done.signal).then(() => woken),
      waitForRecheck(done.signal).then(() => woken),
    ]);
  } finally {
    signal.removeEventListener('abort', onAbort);
    done.abort();
  }
}
