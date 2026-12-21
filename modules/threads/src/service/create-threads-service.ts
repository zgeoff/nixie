import { defineFeature } from '@heynixie/kernel';
import type { Feature, Outbox, Scope, Service, Worker, WriteTx } from '@heynixie/kernel';
import { THREADS_SERVICE, THREAD_KINDS, THREAD_SUBJECT_TYPE } from '../constants.ts';
import { writeDelivery } from '../messages/write-delivery.ts';
import type { DeliveryFacts, WakeLimit } from '../messages/write-delivery.ts';
import { writeLateResult } from '../messages/write-late-result.ts';
import { isRunnable, runnerKey } from '../runners/runner-key.ts';
import type { Runnable } from '../runners/runner-key.ts';
import { pickAllowed } from '../runs/pick-allowed.ts';
import { writeInterrupted } from '../runs/write-interrupted.ts';
import { writeRunBegan } from '../runs/write-run-began.ts';
import { writeRunStopped } from '../runs/write-run-stopped.ts';
import { THREADS_MIGRATIONS } from '../schema/threads-migrations.ts';
import { readThreadRow } from '../state/read-thread-row.ts';
import { THREADS_PROJECTION } from '../state/threads-projection.ts';
import { readNextThread } from '../steps/read-next-thread.ts';
import { runStep } from '../steps/run-step.ts';
import type { RunningStep, StepDeps } from '../steps/run-step.ts';
import { writeSaid } from '../steps/write-said.ts';
import { writeTaken } from '../steps/write-taken.ts';
import { writeThreadFinished } from '../thread/write-thread-finished.ts';
import { writeThreadOpened } from '../thread/write-thread-opened.ts';
import type { AnyMessageType, ThreadsScope, ThreadsTables } from '../types.ts';
import { attachKey, pickAttachable } from './attach-key.ts';
import type { ThreadsPorts } from './attach-key.ts';
import { collectMessageTypes } from './collect-message-types.ts';
import { findUsesIssue } from './find-uses-issue.ts';

export interface ThreadsOptions {
  // The actor every thread acts as.
  readonly actorID: string;

  // The actor whose messages read as the user's. Every other actor is named for what it is.
  readonly userID: string;

  // The operations in a kind's column of the capabilities table.
  readonly operationsFor: (kind: string) => readonly string[];

  // Whether a row of the capabilities table names the kind.
  readonly isKindNamed: (kind: string) => boolean;

  // How many wakes in a row threads may give each other, 1 or more, and the thread told once a
  // message passes it. A message past it arrives without a wake.
  readonly wakeLimit: WakeLimit;
}

type ThreadsOwner = Feature<ThreadsScope, Readonly<Record<string, never>>>;

export interface ThreadsService extends Service<typeof THREADS_SERVICE, ThreadsOwner> {
  readonly owner: ThreadsOwner;

  // Takes the kernel's late notices.
  readonly outbox: Outbox;
}

// A hold or its release is an event on this subject, so a thread a release frees steps at once.
const HOLD_SUBJECT_TYPE = 'kernel.hold';
const STEP_EVERY_MS = 60_000;
const STEP_BACK_OFF_MS = 1000;

// The threads service. Each call builds its own kit, so every host turns on a fresh one.
export function createThreadsService(options: ThreadsOptions): ThreadsService {
  const times = options.wakeLimit.times;

  if (!Number.isInteger(times) || times < 1) {
    throw new Error(`wakeLimit.times is ${String(times)}; give a whole number of 1 or more`);
  }

  const kit = defineFeature<ThreadsTables>()({
    name: THREADS_SERVICE,
    subjects: { thread: { shortIDPrefix: 'thr' }, message: { shortIDPrefix: 'msg' } },
    migrations: THREADS_MIGRATIONS,
  });

  // The steps running now, by thread. One process holds the store, so memory is enough of a claim.
  const steps = new Map<string, RunningStep>();

  // The threads whose last step failed, the longest ago first. Each waits behind the other ready
  // threads until it steps without failing.
  const failed = new Set<string>();

  // Every type installed, known once the service starts.
  const known: { types: ReadonlyMap<string, AnyMessageType> } = { types: new Map() };

  const facts: DeliveryFacts = {
    userID: options.userID,
    isForUser: (type) => known.types.get(type)?.isForUser === true,
    wakeLimit: options.wakeLimit,
  };

  // A step that is running hears at once, once the end of its run has committed.
  const abortAfterCommit = (tx: WriteTx<ThreadsScope>, threadID: string) => {
    const step = steps.get(threadID);

    tx.afterCommit(() => {
      step?.over.abort();
    });
  };

  const ports: ThreadsPorts = {
    deliver: kit.port((tx, request) => writeDelivery(tx, facts, request)),
    readThread: kit.readPort(async (tx, threadID) => {
      const thread = await readThreadRow(tx, threadID);

      return thread === null ? null : { kind: thread.kind, state: thread.state };
    }),
    open: kit.port((tx, feature, thread) =>
      writeThreadOpened(tx, options.operationsFor, feature, thread),
    ),
    begin: kit.port((tx, beginning) => writeRunBegan(tx, options.operationsFor, beginning)),
    finish: kit.port(async (tx, finishing) => {
      await writeThreadFinished(tx, facts, finishing);

      abortAfterCommit(tx, finishing.threadID);
    }),
    stop: kit.port(async (tx, finishing) => {
      const run = await writeRunStopped(tx, facts, finishing);

      abortAfterCommit(tx, finishing.threadID);

      return run;
    }),
    interrupt: kit.port(async (tx, feature, threadID) => {
      const step = steps.get(threadID);

      const isKept = await writeInterrupted(tx, {
        feature,
        threadID,
        isRunning: step !== undefined,
      });

      if (isKept) {
        tx.afterCommit(() => {
          step?.interrupt.abort();
        });
      }
    }),
    readAllowed: kit.readPort(async (tx, threadID) => {
      const thread = await readThreadRow(tx, threadID);

      return thread === null ? null : pickAllowed(thread, options.operationsFor);
    }),
    readWaiting: kit.readPort(async (tx, threadID) => {
      const waiting = await tx.db
        .selectFrom('threads_messages')
        .select((eb) => eb.fn.countAll<number>().as('count'))
        .where('thread_id', '=', threadID)
        .where('state', '=', 'unread')
        .where('wakes', '=', 1)
        .executeTakeFirstOrThrow();

      return waiting.count;
    }),
  };

  const take = kit.port(writeTaken);
  const say = kit.port(writeSaid);

  const owner = kit.feature({
    operations: {},
    projections: [kit.projection(THREADS_PROJECTION)],
  });

  return {
    key: THREADS_SERVICE,
    owner,
    outbox: kit.port((tx, notice) => writeLateResult(tx, facts, notice)),
    access: 'feature-code',
    check: (uses) => findUsesIssue(uses, options.isKindNamed),
    start: (uses, context) => {
      const releases = uses.map((installed) => pickAttachable(installed)[attachKey].attach(ports));

      known.types = collectMessageTypes(uses);

      const workers = uses.flatMap((installed): Worker<ThreadsScope>[] => {
        const use: object = installed.use;

        if (!isRunnable(use)) {
          return [];
        }

        const deps: StepDeps = {
          ...pickRunner(use),
          types: known.types,
          take,
          say,
          operationsFor: options.operationsFor,
          makeCapability: (reach, cause, onlyUses) =>
            context.capability(options.actorID, reach, cause, onlyUses),
        };

        return Array.from({ length: deps.options.slots }, (_, slot) =>
          kit.worker({
            name: `${installed.feature}-${String(slot + 1)}`,
            everyMs: STEP_EVERY_MS,
            backOffMs: STEP_BACK_OFF_MS,

            // Each step reads the holds on its thread's whole cause itself, a pause of all of nixie
            // among them, so a runner that runs while held can go on through that pause.
            runsWhileHeld: true,
            wakesOn: {
              kinds: Object.values(THREAD_KINDS),
              subjectTypes: [THREAD_SUBJECT_TYPE, HOLD_SUBJECT_TYPE],
            },
            work: async (ctx) => {
              // Threads whose cause was stopped this round, which wait for the next wake.
              const revoked = new Set<string>();

              while (!ctx.signal.aborted) {
                const next = await ctx.read((tx) =>
                  readNextThread(
                    tx,
                    {
                      feature: installed.feature,
                      runsWhileHeld: deps.options.runsWhileHeld === true,
                    },
                    new Set([...steps.keys(), ...revoked]),
                    failed,
                  ),
                );

                const threadID = next.thread?.thread_id;

                // Another slot may have claimed it while this one read.
                if (threadID === undefined || steps.has(threadID)) {
                  return { nextAtMs: threadID === undefined ? next.nextAtMs : ctx.atMs };
                }

                const running = { over: new AbortController(), interrupt: new AbortController() };

                steps.set(threadID, running);

                try {
                  const end = await runStep(deps, ctx, threadID, running);

                  failed.delete(threadID);

                  if (end === 'revoked') {
                    revoked.add(threadID);
                  }
                } catch (error) {
                  // Moved to the back, behind each thread that failed before it.
                  failed.delete(threadID);
                  failed.add(threadID);
                  throw error;
                } finally {
                  steps.delete(threadID);
                }
              }

              return { nextAtMs: null };
            },
          }),
        );
      });

      return {
        workers,
        stop: () => {
          for (const release of releases) {
            release();
          }

          return Promise.resolve([]);
        },
      };
    },
  };
}

// The runner's feature binding and options, read once the host has bound the use.
function pickRunner(use: Runnable<Scope>): Pick<StepDeps, 'binding' | 'options'> {
  const runner = use[runnerKey];

  return { binding: runner.getBinding(), options: runner.options };
}
