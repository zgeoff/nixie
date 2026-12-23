import type { WriteTransaction } from '@heynixie/storage';
import { ERASED_KIND } from '../constants.ts';
import { isDamagedRecord } from '../log/damaged-record-error.ts';
import type { SealedRecord } from '../log/read-envelope.ts';
import { readEnvelope, readSealedRecords } from '../log/read-envelope.ts';
import type {
  EventEnvelope,
  KeyRing,
  MarkedProjection,
  MemoryProjection,
  MemoryReplay,
  PayloadRead,
  ProjectedEvent,
  StoppedProjection,
} from '../types.ts';
import { openReplayPayload } from './open-replay-payload.ts';
import { readReplayPage } from './read-replay-page.ts';
import { readRowPage } from './read-row-page.ts';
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

  // skippable is a step of the replay with no words in it, so a fault there costs only its event.
  readonly kind: 'apply' | 'forget' | 'skippable';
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
        batches.push({ projection, steps: await readReplaySteps(tx, keyRing, projection) });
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

      return { events: batches.reduce((total, batch) => total + batch.steps.length, 0) };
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
// it the words of an erased or a damaged event, so there it only skips the event.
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

      if (step.kind === 'skippable') {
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

  for (;;) {
    const page = await readStepPage(tx, keyRing, projection, afterSeq);

    if (page === null) {
      return steps;
    }

    steps.push(...page.steps);

    afterSeq = page.lastSeq;
  }
}

interface StepPage {
  readonly steps: readonly FeedStep[];
  readonly lastSeq: number;
}

// The steps for the next events of the projection's kinds, or null when none is left. A damaged
// record fails the read of its page, so that page is read again one event at a time.
async function readStepPage(
  tx: WriteTransaction,
  keyRing: KeyRing,
  projection: MemoryProjection,
  afterSeq: number,
): Promise<StepPage | null> {
  try {
    const page = await readReplayPage(tx, projection.kinds, afterSeq);

    const last = page.at(-1);

    return last === undefined
      ? null
      : { steps: await readSteps(tx, keyRing, projection, page), lastSeq: last.seq };
  } catch (error) {
    if (!isDamagedRecord(error)) {
      throw error;
    }
  }

  const steps: FeedStep[] = [];
  let lastSeq = afterSeq;

  for (const row of await readRowPage(tx, projection.kinds, afterSeq)) {
    try {
      const envelope = await readEnvelope(tx, row.event_id);

      const found = envelope === null ? [] : [envelope];

      const read = await readSteps(tx, keyRing, projection, found);

      steps.push(...read);
    } catch (error) {
      if (!isDamagedRecord(error)) {
        throw error;
      }

      steps.push(buildDamagedStep(row.event_id, error));
    }

    lastSeq = row.seq;
  }

  return { steps, lastSeq };
}

async function readSteps(
  tx: WriteTransaction,
  keyRing: KeyRing,
  projection: MemoryProjection,
  envelopes: readonly EventEnvelope[],
): Promise<readonly FeedStep[]> {
  const records = await readSealedRecords(
    tx,
    envelopes.map((envelope) => envelope.eventID),
  );

  return envelopes.map((envelope) =>
    readReplayStep(keyRing, projection, envelope, records.get(envelope.eventID)),
  );
}

function readReplayStep(
  keyRing: KeyRing,
  projection: MemoryProjection,
  envelope: EventEnvelope,
  record: SealedRecord | undefined,
): FeedStep {
  const eventID = envelope.eventID;
  let payload: PayloadRead;

  try {
    payload = openReplayPayload(keyRing, eventID, record);
  } catch (error) {
    if (error instanceof ReplayError) {
      return buildDamagedStep(eventID, error);
    }

    throw error;
  }

  if (payload.kind !== 'present') {
    return {
      eventID,
      kind: 'skippable',
      run: () => {
        projection.forget(envelope);
      },
    };
  }

  const event: ProjectedEvent = { ...envelope, data: payload.payload };

  return {
    eventID,
    kind: 'apply',
    run: () => {
      projection.apply(event);
    },
  };
}

// Fails in its place in the replay, so the event is reported like any other that is skipped.
function buildDamagedStep(eventID: string, damage: Error): FeedStep {
  return {
    eventID,
    kind: 'skippable',
    run: () => {
      throw damage;
    },
  };
}
