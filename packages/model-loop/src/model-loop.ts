import type { Worker } from '@heynixie/core';
import { DEFAULT_LOOP_SETTINGS } from './constants.ts';
import { buildInterrupt } from './operations/build-interrupt.ts';
import { buildReadTranscript } from './operations/build-read-transcript.ts';
import { LOOP_SCHEMA } from './state/loop-schema.ts';
import { recordsProjection } from './state/records-projection.ts';
import { runThreadPass } from './turn/run-thread-pass.ts';
import type { LoopRuntime } from './turn/types.ts';
import type { ModelLoop, ModelLoopOptions, Thread, ThreadPool } from './types.ts';

// The transcript lives in the event log, so a restart picks up a turn where the last pass left it.
// Each fixed thread has a worker of its own, so a long turn on one never holds up another.
export function modelLoop(options: ModelLoopOptions): ModelLoop {
  const fixedIDs = new Set(options.threads.map((thread) => thread.threadID));

  if (fixedIDs.size !== options.threads.length) {
    throw new Error('modelLoop needs a distinct threadID for each thread');
  }

  const runtime: LoopRuntime = {
    provider: options.provider,
    dispatch: options.dispatch,
    system: options.system,
    tools: options.tools ?? [],
    context: options.context ?? [],
    onUpdate: options.onUpdate ?? ignoreUpdate,
    settings: { ...DEFAULT_LOOP_SETTINGS, ...options.settings },
    active: new Map(),
  };

  const claimed = new Set<string>(fixedIDs);

  return {
    name: 'loop',
    schema: LOOP_SCHEMA,
    projections: [recordsProjection],
    operations: {
      'loop.interrupt': buildInterrupt(runtime.active),
      'loop.transcript': buildReadTranscript(),
    },
    workers: [
      ...options.threads.map((thread) => buildThreadWorker(runtime, thread)),
      ...(options.pools ?? []).flatMap((pool) => buildPoolWorkers(runtime, pool, claimed)),
    ],
  };
}

// With no subscriber wired, the event log alone records each turn.
function ignoreUpdate(): void {
  // nothing listens
}

function buildThreadWorker(runtime: LoopRuntime, thread: Thread): Worker {
  return {
    name: `thread-${thread.threadID}`,
    everyMs: runtime.settings.everyMs,
    run: (ctx) => runThreadPass(ctx, runtime, thread),
  };
}

function buildPoolWorkers(runtime: LoopRuntime, pool: ThreadPool, claimed: Set<string>): Worker[] {
  return Array.from({ length: pool.slots }, (_, slot) => ({
    name: `pool-${pool.name}-${slot + 1}`,
    everyMs: runtime.settings.everyMs,
    run: async (ctx) => {
      const errors: unknown[] = [];

      for (const thread of await pool.list(ctx.signal)) {
        if (claimed.has(thread.threadID) || ctx.signal.aborted) {
          continue;
        }

        claimed.add(thread.threadID);

        try {
          await runThreadPass(ctx, runtime, thread);
        } catch (error) {
          errors.push(error);
        } finally {
          claimed.delete(thread.threadID);
        }
      }

      // One thread's failure leaves the threads after it to run, and still reaches core's log.
      if (errors.length > 0) {
        throw new AggregateError(
          errors,
          `${errors.length} threads of the ${pool.name} pool failed`,
        );
      }
    },
  }));
}
