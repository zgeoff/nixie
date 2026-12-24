import { declined, defineFeature } from '@heynixie/kernel';
import type {
  ReadTx,
  WiredPort,
  WiredRead,
  WiredReadPort,
  WiredTx,
  Worker,
  WriteTx,
} from '@heynixie/kernel';
import { AGENT_SERVICE } from '../constants.ts';
import type { GuestUse, PricedRequest } from '../types.ts';
import { buildInterrupt } from './operations/build-interrupt.ts';
import type { PassInterrupt } from './operations/build-interrupt.ts';
import { buildReadTranscript } from './operations/build-read-transcript.ts';
import { buildRecordsProjection } from './state/build-records-projection.ts';
import { createLoopTables } from './state/create-loop-tables.ts';
import { probeInterrupted } from './state/probe-interrupted.ts';
import type { LoopTables } from './state/types.ts';
import { writeFreshStart } from './state/write-fresh-start.ts';
import type { LoopFeature, LoopScope } from './types.ts';

type HearPriced = (wired: WiredTx, end: PricedRequest) => Promise<void>;

export interface BuiltLoop {
  readonly feature: LoopFeature;

  // The loop's own scope inside another owner's transaction, so both commit together.
  readonly runPort: <T>(wired: WiredTx, work: (tx: WriteTx<LoopScope>) => Promise<T>) => Promise<T>;
  readonly readPort: <T>(
    wired: WiredRead,
    work: (tx: ReadTx<LoopScope>) => Promise<T>,
  ) => Promise<T>;

  // Tells the hook of a request's end. What the hook wrote is undone when it throws, and the text of
  // its error comes back.
  readonly hearPriced: WiredPort<[hear: HearPriced, end: PricedRequest], string | null>;

  // The worker that runs when an event is written on one of the subjects, or null for none.
  readonly buildLookWorker: (
    subjectTypes: readonly string[],
    look: Worker<LoopScope>['work'],
  ) => Worker<LoopScope> | null;
  readonly startFresh: WiredPort<[threadID: string], void>;
  readonly probeInterrupted: WiredReadPort<[threadID: string], boolean>;
}

const LOOK_EVERY_MS = 60 * 60_000;

// The loop's tables, transcript and operations, and the ports that a step and a feature call in their
// own transactions.
export function buildLoopFeature(
  active: ReadonlyMap<string, AbortController>,
  passInterrupt: PassInterrupt,
  guest: GuestUse | null,
): BuiltLoop {
  const kit = defineLoopKit(guest);

  return {
    feature: kit.feature({
      operations: {
        'agent.interrupt': buildInterrupt(kit, active, passInterrupt),
        'agent.transcript': buildReadTranscript(kit),
      },
      projections: [buildRecordsProjection(kit)],
    }),
    runPort: <T>(wired: WiredTx, work: (tx: WriteTx<LoopScope>) => Promise<T>) =>
      kit.port((tx) => work(tx))(wired),
    readPort: <T>(wired: WiredRead, work: (tx: ReadTx<LoopScope>) => Promise<T>) =>
      kit.readPort((tx) => work(tx))(wired),
    hearPriced: kit.port(runPricedHook),
    buildLookWorker: (subjectTypes, look) =>
      subjectTypes.length === 0
        ? null
        : kit.worker({
            name: 'look-again',
            everyMs: LOOK_EVERY_MS,

            // The user may be waiting for the answer in a pause too, and a step reads its own holds.
            runsWhileHeld: true,
            wakesOn: { subjectTypes },
            work: look,
          }),
    startFresh: kit.port(writeFreshStart),
    probeInterrupted: kit.readPort(probeInterrupted),
  };
}

function defineLoopKit(guest: GuestUse | null) {
  return defineFeature<LoopTables>()({
    name: AGENT_SERVICE,
    subjects: { thread: { shortIDPrefix: 'agt' } },
    migrations: [{ name: 'create-records', up: createLoopTables }],
    uses: guest === null ? {} : { guest },
  });
}

async function runPricedHook(tx: WriteTx<LoopScope>, hear: HearPriced, end: PricedRequest) {
  try {
    await hear(tx.wired, end);

    return null;
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);

    return declined(detail);
  }
}
