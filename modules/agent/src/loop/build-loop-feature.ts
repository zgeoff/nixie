import { fileStore } from '@heynixie/files';
import type { Files } from '@heynixie/files';
import { defineFeature } from '@heynixie/kernel';
import type { ReadTx, WiredRead, WiredTx, Worker, WriteTx } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import type { AgentRuntime } from '../types.ts';
import { buildCopiesProjection } from './copies/build-copies-projection.ts';
import { createCopiesTable } from './copies/create-copies-table.ts';
import { runCopiesCleanUp } from './copies/run-copies-clean-up.ts';
import type { CopyLimits } from './copies/types.ts';
import { buildInterrupt } from './operations/build-interrupt.ts';
import type { InterruptThread } from './operations/build-interrupt.ts';
import { buildReadTranscript } from './operations/build-read-transcript.ts';
import { buildRecordsProjection } from './state/build-records-projection.ts';
import { createLoopTables } from './state/create-loop-tables.ts';
import { readIdleSinceMs } from './state/read-idle-since-ms.ts';
import { removeTranscript } from './state/remove-transcript.ts';
import type { LoopTables } from './state/types.ts';
import { writeWake } from './state/write-wake.ts';
import type { LoopScope, ModelLoop } from './types.ts';

export type LoopWorkers = (kit: ReturnType<typeof defineLoopKit>) => readonly Worker<LoopScope>[];

const CLEAN_UP_EVERY_MS = 60 * 60 * 1000;

export interface BuiltLoop extends ModelLoop {
  // Where copies of model requests are kept, when the plan turned them on.
  readonly copies?: Files;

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
  copies: CopyLimits | null = null,
  interruptThread: InterruptThread = () => Promise.resolve(),
): BuiltLoop {
  const files = copies === null ? null : fileStore();
  const kit = defineLoopKit(files);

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
        'agent.interrupt': buildInterrupt(kit, active, interruptThread),
        'agent.transcript': buildReadTranscript(kit),
      },
      projections: [buildRecordsProjection(kit), buildCopiesProjection(kit)],
      workers: [
        ...workers(kit),
        ...(copies === null
          ? []
          : [
              kit.worker({
                name: 'copies',
                everyMs: CLEAN_UP_EVERY_MS,
                runsWhileHeld: true,
                work: (context) => runCopiesCleanUp(context, copies),
              }),
            ]),
      ],
    }),
    runtime,
    ...(files === null ? {} : { copies: files }),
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

function defineLoopKit(files: ReturnType<typeof fileStore> | null) {
  return defineFeature<LoopTables>()({
    name: 'agent',
    subjects: { thread: { shortIDPrefix: 'l' }, request: {} },
    migrations: [
      { name: 'create-records', up: createLoopTables },
      { name: 'create-copies', up: createCopiesTable },
    ],
    uses: files === null ? {} : { files },
  });
}
