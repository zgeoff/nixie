import type { AgentRuntime } from '@heynixie/agent';
import { defineFeature } from '@heynixie/kernel';
import type { ReadTx, WiredRead, WiredTx, Worker, WriteTx } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import { buildInterrupt } from './operations/build-interrupt.ts';
import { buildReadTranscript } from './operations/build-read-transcript.ts';
import { buildRecordsProjection } from './state/build-records-projection.ts';
import { createLoopTables } from './state/create-loop-tables.ts';
import { readIdleSinceMs } from './state/read-idle-since-ms.ts';
import { removeTranscript } from './state/remove-transcript.ts';
import type { LoopTables } from './state/types.ts';
import { writeWake } from './state/write-wake.ts';
import type { LoopScope, ModelLoop } from './types.ts';

export type LoopWorkers = (kit: ReturnType<typeof defineLoopKit>) => readonly Worker<LoopScope>[];

export interface BuiltLoop extends ModelLoop {
  // Runs work as the loop inside another feature's transaction, so a step keeps the transcript with
  // everything else it keeps.
  readonly runPort: <T>(wired: WiredTx, work: (tx: WriteTx<LoopScope>) => Promise<T>) => Promise<T>;
  readonly readPort: <T>(
    wired: WiredRead,
    work: (tx: ReadTx<LoopScope>) => Promise<T>,
  ) => Promise<T>;
}

// The loop's tables, transcript and operations, with the workers that run its turns, and the
// ports tasks and the distribution call in their own transactions.
export function buildLoopFeature(
  active: ReadonlyMap<string, AbortController>,
  workers: LoopWorkers,
): BuiltLoop {
  const kit = defineLoopKit();

  const runtime: AgentRuntime = {
    wake: kit.port(writeWake),
    readIdleSinceMs: kit.readPort(readIdleSinceMs),
    eraseTranscript: kit.port(removeTranscript),
  };

  const run = kit.port((tx, work: (tx: WriteTx<LoopScope>) => Promise<void>) => work(tx));

  // A read port's transaction, handed to work of any answer.
  const read = async <T>(
    wired: WiredRead,
    work: (tx: ReadTx<LoopScope>) => Promise<T>,
  ): Promise<T> => {
    const kept: { value: T }[] = [];

    await enter(wired, async (tx) => {
      kept.push({ value: await work(tx) });
    });

    const [first] = kept;

    invariant(first !== undefined, 'the read ran');

    return first.value;
  };

  const enter = kit.readPort((tx, work: (tx: ReadTx<LoopScope>) => Promise<void>) => work(tx));

  return {
    feature: kit.feature({
      operations: {
        'loop.interrupt': buildInterrupt(kit, active),
        'loop.transcript': buildReadTranscript(kit),
      },
      projections: [buildRecordsProjection(kit)],
      workers: workers(kit),
    }),
    runtime,
    runPort: async (wired, work) => {
      const kept: { value: Awaited<ReturnType<typeof work>> }[] = [];

      await run(wired, async (tx) => {
        kept.push({ value: await work(tx) });
      });

      const [first] = kept;

      invariant(first !== undefined, 'the work ran');

      return first.value;
    },
    readPort: (wired, work) => read(wired, work),
  };
}

function defineLoopKit() {
  return defineFeature<LoopTables>()({
    name: 'loop',
    subjects: { thread: { shortIDPrefix: 'l' } },
    migrations: [{ name: 'create-records', up: createLoopTables }],
  });
}
