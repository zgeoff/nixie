import type { WriteTransaction } from '@heynixie/storage';
import { ERASED_KIND } from '../constants.ts';
import { readSealedRecords } from '../log/read-envelope.ts';
import type {
  EventEnvelope,
  KeyRing,
  MarkedProjection,
  MemoryProjection,
  MemoryReplay,
  ProjectedEvent,
  StoppedProjection,
} from '../types.ts';
import { openReplayPayload } from './open-replay-payload.ts';
import { readReplayPage } from './rebuild-projection.ts';
import { ReplayError } from './replay-error.ts';

export interface MemoryFeed {
  readonly kinds: ReadonlySet<string>;
  readonly queueApply: (tx: WriteTransaction, event: ProjectedEvent) => void;
  readonly queueForget: (tx: WriteTransaction, envelope: EventEnvelope) => void;
  readonly replay: (tx: WriteTransaction) => Promise<MemoryReplay>;
}

type FeedState =
  | { readonly kind: 'waiting' }
  | { readonly kind: 'replay-queued'; readonly replay: object }
  | { readonly kind: 'live' };

interface FeedStep {
  readonly eventID: string;
  readonly kind: 'apply' | 'forget' | 'replay-forget';
  readonly run: () => void;
}

interface ProjectionSteps {
  readonly projection: MemoryProjection;
  readonly steps: readonly FeedStep[];
}

interface FeedStops {
  readonly isStopped: (name: string) => boolean;
  readonly markStopped: (stopped: StoppedProjection) => void;

  // The projection goes on without the event.
  readonly markSkipped: (skipped: MarkedProjection) => void;
}

// Each runs in a commit hook, so it only changes memory and never throws.
interface FeedPoints {
  readonly onStopped?: (stopped: StoppedProjection) => void;
  readonly onSkipped?: (skipped: MarkedProjection) => void;
}

// Feeds memory projections through commit hooks, which run in commit order and never after a
// rollback. Until a replay commits, hooks feed nothing and the replay reads those events instead.
// A replay that rolled back never applies, so it can run again.
export function createMemoryFeed(
  projections: readonly MemoryProjection[],
  keyRing: KeyRing,
  points: FeedPoints = {},
): MemoryFeed {
  let state: FeedState = { kind: 'waiting' };

  const stopped = new Set<string>();

  const markStopped = (projection: StoppedProjection): void => {
    stopped.add(projection.name);
    points.onStopped?.(projection);
  };

  const stops: FeedStops = {
    isStopped: (name) => stopped.has(name),
    markStopped,
    markSkipped: (skipped) => {
      points.onSkipped?.(skipped);
    },
  };

  const queueFor = (
    tx: WriteTransaction,
    envelope: EventEnvelope,
    kind: FeedStep['kind'],
    feed: (projection: MemoryProjection) => void,
  ) => {
    const listening = projections.filter((projection) => projection.kinds.includes(envelope.kind));

    if (state.kind === 'waiting' || listening.length === 0) {
      return;
    }

    tx.queueCommitHook(() => {
      if (state.kind !== 'live') {
        return;
      }

      runProjectionSteps(
        stops,
        listening.map((projection) => ({
          projection,
          steps: [
            {
              eventID: envelope.eventID,
              kind,
              run: () => {
                feed(projection);
              },
            },
          ],
        })),
      );
    });
  };

  return {
    kinds: new Set(projections.flatMap((projection) => projection.kinds)),
    queueApply: (tx, event) => {
      // A projection may drop words by the log's record of an erasure too, in place of a forget.
      const kind = event.kind === ERASED_KIND ? 'forget' : 'apply';

      queueFor(tx, event, kind, (projection) => {
        projection.apply(event);
      });
    },
    queueForget: (tx, envelope) => {
      queueFor(tx, envelope, 'forget', (projection) => {
        projection.forget(envelope);
      });
    },
    replay: async (tx) => {
      if (state.kind === 'live') {
        throw new Error('the memory projections were already replayed; replay them once, at start');
      }

      const batches: ProjectionSteps[] = [];

      for (const projection of projections) {
        try {
          batches.push({ projection, steps: await readReplaySteps(tx, keyRing, projection) });
        } catch (error) {
          if (error instanceof ReplayError) {
            return {
              kind: 'failed',
              name: projection.name,
              eventID: error.eventID,
              detail: error.message,
            };
          }

          throw error;
        }
      }

      const replay = {};

      state = { kind: 'replay-queued', replay };

      tx.queueCommitHook(() => {
        if (state.kind !== 'replay-queued' || state.replay !== replay) {
          return;
        }

        state = { kind: 'live' };

        runProjectionSteps(stops, batches);
      });

      return {
        kind: 'replayed',
        events: batches.reduce((total, batch) => total + batch.steps.length, 0),
      };
    },
  };
}

// A projection that throws has state the log can no longer vouch for, so it gets no later event
// until a restart replays it. The others keep going, and the hook throws one error naming each fault,
// which the store hands to the host.
function runProjectionSteps(stops: FeedStops, batches: readonly ProjectionSteps[]): void {
  const failures = batches.flatMap((batch) => runSteps(stops, batch));

  if (failures.length > 0) {
    throw new Error(failures.join('; '));
  }
}

// A projection that can't forget is cleared, so it never shows forgotten words. A replay never gave
// it the words of an erased event, so there it only skips the event.
function runSteps(stops: FeedStops, batch: ProjectionSteps): readonly string[] {
  const name = batch.projection.name;
  const failures: string[] = [];

  for (const step of batch.steps) {
    if (stops.isStopped(name)) {
      if (step.kind === 'forget') {
        batch.projection.clear();
      }

      continue;
    }

    try {
      step.run();
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);

      if (step.kind === 'replay-forget') {
        stops.markSkipped({ name, reason: `it skipped event ${step.eventID}: ${detail}` });
        failures.push(`in-memory projection ${name} skipped event ${step.eventID}: ${detail}`);
        continue;
      }

      if (step.kind === 'forget') {
        batch.projection.clear();
      }

      stops.markStopped({ name, reason: detail });
      failures.push(`in-memory projection ${name} stopped at event ${step.eventID}: ${detail}`);
    }
  }

  return failures;
}

async function readReplaySteps(
  tx: WriteTransaction,
  keyRing: KeyRing,
  projection: MemoryProjection,
): Promise<FeedStep[]> {
  const steps: FeedStep[] = [];
  let afterSeq = 0;

  let page = await readReplayPage(tx, projection.kinds, afterSeq);

  while (page.length > 0) {
    const eventIDs = page.map((envelope) => envelope.eventID);

    const records = await readSealedRecords(tx, eventIDs);

    for (const envelope of page) {
      const eventID = envelope.eventID;
      const payload = openReplayPayload(keyRing, eventID, records.get(eventID));

      if (payload.kind === 'present') {
        const event: ProjectedEvent = { ...envelope, data: payload.payload };

        steps.push({
          eventID: envelope.eventID,
          kind: 'apply',
          run: () => {
            projection.apply(event);
          },
        });
      } else {
        steps.push({
          eventID: envelope.eventID,
          kind: 'replay-forget',
          run: () => {
            projection.forget(envelope);
          },
        });
      }

      afterSeq = envelope.seq;
    }

    page = await readReplayPage(tx, projection.kinds, afterSeq);
  }

  return steps;
}
