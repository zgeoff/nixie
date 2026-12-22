import { defineFeature } from '@heynixie/kernel';
import type { Worker } from '@heynixie/kernel';
import { AGENT_SERVICE } from '../constants.ts';
import type { AgentRuntime } from '../types.ts';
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

// The loop's tables, transcript and operations, with the workers that run its turns, and the
// ports tasks and the distribution call in their own transactions.
export function buildLoopFeature(
  active: ReadonlyMap<string, AbortController>,
  workers: LoopWorkers,
): ModelLoop {
  const kit = defineLoopKit();

  const runtime: AgentRuntime = {
    wake: kit.port(writeWake),
    readIdleSinceMs: kit.readPort(readIdleSinceMs),
    eraseTranscript: kit.port(removeTranscript),
  };

  return {
    feature: kit.feature({
      operations: {
        'agent.interrupt': buildInterrupt(kit, active),
        'agent.transcript': buildReadTranscript(kit),
      },
      projections: [buildRecordsProjection(kit)],
      workers: workers(kit),
    }),
    runtime,
  };
}

function defineLoopKit() {
  return defineFeature<LoopTables>()({
    name: AGENT_SERVICE,
    subjects: { thread: { shortIDPrefix: 'agt' } },
    migrations: [{ name: 'create-records', up: createLoopTables }],
  });
}
