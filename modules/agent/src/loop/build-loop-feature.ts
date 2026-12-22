import { defineFeature } from '@heynixie/kernel';
import type { ReadTx, WiredPort, WiredRead, WiredTx, Worker, WriteTx } from '@heynixie/kernel';
import { AGENT_SERVICE } from '../constants.ts';
import type { AgentRuntime } from '../types.ts';
import { buildInterrupt } from './operations/build-interrupt.ts';
import type { PassInterrupt } from './operations/build-interrupt.ts';
import { buildReadTranscript } from './operations/build-read-transcript.ts';
import { buildRecordsProjection } from './state/build-records-projection.ts';
import { createLoopTables } from './state/create-loop-tables.ts';
import { readIdleSinceMs } from './state/read-idle-since-ms.ts';
import { removeTranscript } from './state/remove-transcript.ts';
import type { LoopTables } from './state/types.ts';
import { writeFreshStart } from './state/write-fresh-start.ts';
import { writeWake } from './state/write-wake.ts';
import type { LoopScope, ModelLoop } from './types.ts';

export type LoopWorkers = (kit: ReturnType<typeof defineLoopKit>) => readonly Worker<LoopScope>[];

export interface BuiltLoop extends ModelLoop {
  // The loop's own scope inside another owner's transaction, so both commit together.
  readonly runPort: <T>(wired: WiredTx, work: (tx: WriteTx<LoopScope>) => Promise<T>) => Promise<T>;
  readonly readPort: <T>(
    wired: WiredRead,
    work: (tx: ReadTx<LoopScope>) => Promise<T>,
  ) => Promise<T>;
  readonly startFresh: WiredPort<[threadID: string], void>;
}

// The loop's tables, transcript and operations, with the workers that run its turns, and the
// ports tasks and the distribution call in their own transactions.
export function buildLoopFeature(
  active: ReadonlyMap<string, AbortController>,
  workers: LoopWorkers,
  passInterrupt: PassInterrupt = () => Promise.resolve(false),
): BuiltLoop {
  const kit = defineLoopKit();

  const runtime: AgentRuntime = {
    wake: kit.port(writeWake),
    readIdleSinceMs: kit.readPort(readIdleSinceMs),
    eraseTranscript: kit.port(removeTranscript),
  };

  return {
    feature: kit.feature({
      operations: {
        'agent.interrupt': buildInterrupt(kit, active, passInterrupt),
        'agent.transcript': buildReadTranscript(kit),
      },
      projections: [buildRecordsProjection(kit)],
      workers: workers(kit),
    }),
    runtime,
    runPort: <T>(wired: WiredTx, work: (tx: WriteTx<LoopScope>) => Promise<T>) =>
      kit.port((tx) => work(tx))(wired),
    readPort: <T>(wired: WiredRead, work: (tx: ReadTx<LoopScope>) => Promise<T>) =>
      kit.readPort((tx) => work(tx))(wired),
    startFresh: kit.port(writeFreshStart),
  };
}

function defineLoopKit() {
  return defineFeature<LoopTables>()({
    name: AGENT_SERVICE,
    subjects: { thread: { shortIDPrefix: 'agt' } },
    migrations: [{ name: 'create-records', up: createLoopTables }],
  });
}
