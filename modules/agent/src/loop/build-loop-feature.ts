import { defineFeature } from '@heynixie/kernel';
import type {
  ReadTx,
  WiredPort,
  WiredRead,
  WiredReadPort,
  WiredTx,
  WriteTx,
} from '@heynixie/kernel';
import { AGENT_SERVICE } from '../constants.ts';
import { buildInterrupt } from './operations/build-interrupt.ts';
import type { PassInterrupt } from './operations/build-interrupt.ts';
import { buildReadTranscript } from './operations/build-read-transcript.ts';
import { buildRecordsProjection } from './state/build-records-projection.ts';
import { createLoopTables } from './state/create-loop-tables.ts';
import { probeInterrupted } from './state/probe-interrupted.ts';
import { removeTranscript } from './state/remove-transcript.ts';
import type { LoopTables } from './state/types.ts';
import { writeFreshStart } from './state/write-fresh-start.ts';
import type { LoopFeature, LoopScope } from './types.ts';

export interface BuiltLoop {
  readonly feature: LoopFeature;

  // The loop's own scope inside another owner's transaction, so both commit together.
  readonly runPort: <T>(wired: WiredTx, work: (tx: WriteTx<LoopScope>) => Promise<T>) => Promise<T>;
  readonly readPort: <T>(
    wired: WiredRead,
    work: (tx: ReadTx<LoopScope>) => Promise<T>,
  ) => Promise<T>;
  readonly eraseTranscript: WiredPort<[threadID: string], void>;
  readonly startFresh: WiredPort<[threadID: string], void>;
  readonly probeInterrupted: WiredReadPort<[threadID: string], boolean>;
}

// The loop's tables, transcript and operations, and the ports that a step and a feature call in their
// own transactions.
export function buildLoopFeature(
  active: ReadonlyMap<string, AbortController>,
  passInterrupt: PassInterrupt,
): BuiltLoop {
  const kit = defineLoopKit();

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
    eraseTranscript: kit.port(removeTranscript),
    startFresh: kit.port(writeFreshStart),
    probeInterrupted: kit.readPort(probeInterrupted),
  };
}

function defineLoopKit() {
  return defineFeature<LoopTables>()({
    name: AGENT_SERVICE,
    subjects: { thread: { shortIDPrefix: 'agt' } },
    migrations: [{ name: 'create-records', up: createLoopTables }],
  });
}
