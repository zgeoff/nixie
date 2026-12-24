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
import type { GuestUse } from '../types.ts';
import { buildInterrupt } from './operations/build-interrupt.ts';
import type { PassInterrupt } from './operations/build-interrupt.ts';
import { buildReadResults } from './operations/build-read-results.ts';
import { buildReadTranscript } from './operations/build-read-transcript.ts';
import { buildReadTurns } from './operations/build-read-turns.ts';
import { addErasedIndex } from './state/add-erased-index.ts';
import { addRecordReferences } from './state/add-record-references.ts';
import { buildAsksProjection } from './state/build-asks-projection.ts';
import { buildRecordsProjection } from './state/build-records-projection.ts';
import { buildToolUsesProjection } from './state/build-tool-uses-projection.ts';
import { createAsksTable } from './state/create-asks-table.ts';
import { createLoopTables } from './state/create-loop-tables.ts';
import { probeInterrupted } from './state/probe-interrupted.ts';
import type { LoopTables } from './state/types.ts';
import { writeFreshStart } from './state/write-fresh-start.ts';
import type { LoopFeature, LoopScope } from './types.ts';

type TellHook = (wired: WiredTx) => Promise<void>;

export interface BuiltLoop {
  readonly feature: LoopFeature;

  // The loop's own scope inside another owner's transaction, so both commit together.
  readonly runPort: <T>(wired: WiredTx, work: (tx: WriteTx<LoopScope>) => Promise<T>) => Promise<T>;
  readonly readPort: <T>(
    wired: WiredRead,
    work: (tx: ReadTx<LoopScope>) => Promise<T>,
  ) => Promise<T>;

  // Runs a hook of the distribution. What the hook wrote is undone when it throws, and the text of its
  // error comes back.
  readonly runHook: WiredPort<[tell: TellHook], string | null>;

  // The worker that runs when an event is written on one of the subjects, or null for none.
  readonly buildLookWorker: (
    subjectTypes: readonly string[],
    look: Worker<LoopScope>['work'],
  ) => Worker<LoopScope> | null;

  // The worker that looks after the asks, at the start and after each forget.
  readonly buildAskWorker: (work: Worker<LoopScope>['work']) => Worker<LoopScope>;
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
  scrubText: (text: string) => string,
): BuiltLoop {
  const kit = defineLoopKit(guest);

  return {
    feature: kit.feature({
      about: 'read back what your own tools returned earlier on this thread.',
      operations: {
        'agent.interrupt': buildInterrupt(kit, active, passInterrupt),
        'agent.transcript': buildReadTranscript(kit),
        'agent.turns': buildReadTurns(kit),
        'agent.read-results': buildReadResults(kit, scrubText),
      },
      projections: [
        buildRecordsProjection(kit),
        buildAsksProjection(kit),
        buildToolUsesProjection(kit),
      ],
    }),
    runPort: <T>(wired: WiredTx, work: (tx: WriteTx<LoopScope>) => Promise<T>) =>
      kit.port((tx) => work(tx))(wired),
    readPort: <T>(wired: WiredRead, work: (tx: ReadTx<LoopScope>) => Promise<T>) =>
      kit.readPort((tx) => work(tx))(wired),
    runHook: kit.port(runHook),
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
    buildAskWorker: (work) =>
      kit.worker({
        name: 'end-asks',
        everyMs: LOOK_EVERY_MS,

        // A forget runs in a pause too, and an ask that went out before it is still out.
        runsWhileHeld: true,
        wakesOn: { forgets: true },
        work,
      }),
    startFresh: kit.port(writeFreshStart),
    probeInterrupted: kit.readPort(probeInterrupted),
  };
}

function defineLoopKit(guest: GuestUse | null) {
  return defineFeature<LoopTables>()({
    name: AGENT_SERVICE,
    subjects: {
      thread: { shortIDPrefix: 'agt' },
      ask: { shortIDPrefix: 'ask', neverForgotten: true },
      'tool-use': { shortIDPrefix: 'tus', neverForgotten: true },
    },
    migrations: [
      { name: 'create-records', up: createLoopTables },
      { name: 'add-record-references', up: addRecordReferences },
      { name: 'create-asks', up: createAsksTable },
      { name: 'add-erased-index', up: addErasedIndex },
    ],
    uses: guest === null ? {} : { guest },
  });
}

async function runHook(tx: WriteTx<LoopScope>, tell: TellHook) {
  try {
    await tell(tx.wired);

    return null;
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);

    return declined(detail);
  }
}
