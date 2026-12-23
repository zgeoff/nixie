// oxlint-disable new-cap -- oRPC names a procedure's typed errors by their upper-case codes
import type { WireLiveEvent } from '@heynixie/contract';
import { ORPCError, withEventMeta } from '@orpc/server';
import { match } from 'ts-pattern';
import { toSessionCaller } from '../sessions/to-session-caller.ts';
import { waitForEnd } from '../sessions/wait-for-end.ts';
import { writeCheckFailure } from '../sessions/write-check-failure.ts';
import type {
  EventEnvelope,
  FeedEnd,
  HTTPTransportOptions,
  RequestSession,
  SessionPort,
} from '../types.ts';
import type { LiveHub } from './hub-key.ts';
import { toWireEvent } from './to-wire-event.ts';

export interface FollowRequest {
  readonly session: RequestSession;
  readonly afterSeq: number | null;
  readonly previews: boolean;
  readonly signal: AbortSignal;
}

interface FollowErrors {
  readonly UNAUTHORIZED: () => Error;
  readonly STOPPED: () => Error;
  readonly NOT_FOUND: () => Error;
  readonly SESSION_LOCKED: () => Error;
}

// Joins the hub and waits on the session's end or lock before the first read, so nothing that commits
// after opened is missed, and checks the session again after that, so one that closed in between gets
// no event. No action runs on this path, so following leaves nothing in activity.
export async function* readLiveEvents(
  ports: HTTPTransportOptions,
  hub: LiveHub,
  follow: FollowRequest,
  errors: FollowErrors,
): AsyncGenerator<WireLiveEvent> {
  const subscription = hub.subscribe(follow.previews, follow.session.sessionID);

  const stop = new AbortController();

  const onAbort = () => {
    stop.abort();
  };

  follow.signal.addEventListener('abort', onAbort, { once: true });

  void waitForEnd(
    ports,
    { sessionID: follow.session.sessionID, until: 'locked', onEnd: subscription.end },
    stop.signal,
  );

  const throwIfEnded = () => {
    // The lock itself, because the wait above tells of it a moment later.
    const end = subscription.readEnd() ?? readClosed(ports.signedIn, follow.session.sessionID);

    if (end !== null) {
      throw toEndError(end, errors);
    }
  };

  try {
    throwIfEnded();

    const headSeq = await ports.readHeadSeq();

    throwIfEnded();

    if (follow.afterSeq !== null && follow.afterSeq > headSeq) {
      throw errors.NOT_FOUND();
    }

    const capability = ports.openCapability(toSessionCaller(follow.session));
    const log = capability.follow(follow.afterSeq ?? headSeq, stop.signal);
    const events = log[Symbol.asyncIterator]();
    let next: Promise<IteratorResult<EventEnvelope>> | null = null;
    const previews = follow.previews ? await ports.readCurrentPreviews() : [];

    const opening = await ports.signedIn.sessions.check(follow.session.token, { for: 'open' });

    // Its page opens the feed again, so one whose session nobody could check tells the page nothing.
    if (opening.kind === 'failed') {
      writeCheckFailure(ports.log, opening);
      throw new ORPCError('INTERNAL_SERVER_ERROR', { cause: opening.error });
    }

    if (opening.kind === 'stopped') {
      throw errors.STOPPED();
    }

    if (opening.kind === 'refused') {
      throw errors.UNAUTHORIZED();
    }

    if (opening.lock !== 'open') {
      throw errors.SESSION_LOCKED();
    }

    throwIfEnded();

    let checkedAtMs = ports.clock.now();

    yield { kind: 'opened', headSeq, feedID: subscription.feedID };

    for (const preview of previews) {
      throwIfEnded();
      yield { kind: 'preview', preview };
    }

    while (!stop.signal.aborted) {
      for (const queued of subscription.take()) {
        throwIfEnded();
        yield queued;
      }

      throwIfEnded();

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

        throwIfEnded();

        const event = { kind: 'event', event: toWireEvent(woken.result.value) } as const;

        yield withEventMeta(event, { id: String(event.event.seq) });
      }

      if (ports.clock.now() - checkedAtMs >= ports.sessionRecheckMs) {
        checkedAtMs = ports.clock.now();

        const checked = await ports.signedIn.sessions.check(follow.session.token, { for: 'open' });

        if (checked.kind === 'refused') {
          throw errors.UNAUTHORIZED();
        }

        if (checked.kind === 'stopped') {
          throw errors.STOPPED();
        }

        if (checked.kind === 'failed') {
          writeCheckFailure(ports.log, checked);
        }

        if (checked.kind === 'live' && checked.lock !== 'open') {
          throw errors.SESSION_LOCKED();
        }
      }
    }
  } catch (error) {
    // A stop closes the store under a read, and the client keeps its session only when it hears so.
    throwIfEnded();
    throw error;
  } finally {
    follow.signal.removeEventListener('abort', onAbort);
    stop.abort();
    subscription.leave();
  }
}

function readClosed(signedIn: SessionPort, sessionID: string): FeedEnd | null {
  const close = signedIn.findClose(sessionID);

  return close === 'ended' ? 'signed-out' : close;
}

function toEndError(end: FeedEnd, errors: FollowErrors): Error {
  return match(end)
    .with('stopped', () => errors.STOPPED())
    .with('locked', () => errors.SESSION_LOCKED())
    .with('signed-out', () => errors.UNAUTHORIZED())
    .exhaustive();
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
