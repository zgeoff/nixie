import type { Thread, ThreadPool } from '@heynixie/agent';
import type { FeatureKit, Worker } from '@heynixie/kernel';
import { buildLoopFeature } from './build-loop-feature.ts';
import { DEFAULT_LOOP_SETTINGS, LOOP_KINDS } from './constants.ts';
import { readRecheckAtMs } from './turn/read-recheck-at-ms.ts';
import { runThreadWork } from './turn/run-thread-work.ts';
import type { LoopRuntime } from './turn/types.ts';
import type { LoopScope, ModelFor, ModelLoop, ModelLoopOptions } from './types.ts';

// The transcript lives in the event log, so a restart picks up a turn where the last round left it.
// Each fixed thread has a worker of its own, so a long turn on one never holds up another.
export function modelLoop(options: ModelLoopOptions): ModelLoop {
  const fixedIDs = new Set(options.threads.map((thread) => thread.threadID));

  if (fixedIDs.size !== options.threads.length) {
    throw new Error('modelLoop needs a distinct threadID for each thread');
  }

  const settings = { ...DEFAULT_LOOP_SETTINGS, ...options.settings };

  const runtime: LoopRuntime = {
    modelFor: pickModelFor(options, settings.contextWindow),
    tools: options.tools,
    system: options.system,
    context: options.context ?? [],
    onUpdate: options.onUpdate ?? ignoreUpdate,
    settings,
    timeZone: options.timeZone,
    ownerName: options.ownerName,
    active: new Map(),
  };

  const claimed = new Set<string>(fixedIDs);

  return buildLoopFeature(runtime.active, (kit) => [
    ...options.threads.map((thread) => buildThreadWorker(kit, runtime, thread)),
    ...(options.pools ?? []).flatMap((pool) => buildPoolWorkers(kit, runtime, pool, claimed)),
  ]);
}

function pickModelFor(options: ModelLoopOptions, contextWindow: number): ModelFor {
  if (options.modelFor !== undefined) {
    return options.modelFor;
  }

  const model = { provider: options.provider, contextWindow };

  return () => Promise.resolve(model);
}

// With no subscriber wired, the event log alone records each turn.
function ignoreUpdate(): void {
  // nothing listens
}

// What another writer appends for a thread: a wake, or an interrupt of its turn.
const WOKEN_BY_KINDS = [LOOP_KINDS.wake, LOOP_KINDS.interrupt];

// A resume or a let-through records its change on a hold subject, and the loop goes on at once.
const HOLD_SUBJECT_TYPE = 'kernel.hold';

function buildThreadWorker(
  kit: FeatureKit<LoopScope>,
  runtime: LoopRuntime,
  thread: Thread,
): Worker<LoopScope> {
  // The conversation goes on answering during a pause, and its sends wait for the resume.
  return kit.worker({
    name: `thread-${thread.threadID}`,
    runsWhileHeld: true,
    ...pickIntervals(runtime),

    // A message reaches the thread as a subject of its receipt type, such as the conversation's.
    wakesOn: { kinds: WOKEN_BY_KINDS, subjectTypes: [thread.receiptType, HOLD_SUBJECT_TYPE] },
    work: (ctx) => runThreadWork(ctx, runtime, thread),
  });
}

function pickIntervals(runtime: LoopRuntime) {
  return { everyMs: runtime.settings.everyMs, backOffMs: runtime.settings.backOffMs };
}

function buildPoolWorkers(
  kit: FeatureKit<LoopScope>,
  runtime: LoopRuntime,
  pool: ThreadPool,
  claimed: Set<string>,
): Worker<LoopScope>[] {
  return Array.from({ length: pool.slots }, (_, slot) =>
    kit.worker({
      name: `pool-${pool.name}-${String(slot + 1)}`,
      ...pickIntervals(runtime),

      // Every loop kind, so a slot that let a thread go wakes the slots that passed it over.
      wakesOn: {
        kinds: Object.values(LOOP_KINDS),
        subjectTypes: [...pool.wakesOn.subjectTypes, HOLD_SUBJECT_TYPE],
      },
      work: async (ctx) => {
        const errors: unknown[] = [];
        const dueAtMs: (number | null)[] = [];

        const threads = await ctx.write((tx) => pool.list(tx.wired));

        for (const thread of threads) {
          if (ctx.signal.aborted) {
            break;
          }

          // The slot that runs the thread may let it go between commits, and so wake nobody.
          if (claimed.has(thread.threadID)) {
            const recheckAtMs = await readRecheckAtMs(ctx, runtime.settings.backOffMs);

            dueAtMs.push(recheckAtMs);
            continue;
          }

          claimed.add(thread.threadID);

          try {
            const ended = await runThreadWork(ctx, runtime, thread);

            // A commit of this slot's own never wakes this slot, so the slot looks again at once for
            // a thread that the commit lets go on.
            const threadAtMs = ended.hasMoved ? ctx.atMs : ended.nextAtMs;

            dueAtMs.push(threadAtMs);
          } catch (error) {
            errors.push(error);
          } finally {
            claimed.delete(thread.threadID);
          }
        }

        // One thread's failure leaves the threads after it to run, and still reaches the host's log.
        if (errors.length > 0) {
          throw new AggregateError(
            errors,
            `${String(errors.length)} threads of the ${pool.name} pool failed`,
          );
        }

        const known = dueAtMs.filter((atMs) => atMs !== null);

        return { nextAtMs: known.length === 0 ? null : Math.min(...known) };
      },
    }),
  );
}
