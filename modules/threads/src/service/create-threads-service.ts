import { declined, defineFeature } from '@heynixie/kernel';
import type {
  ActionOrigin,
  Declined,
  Effect,
  Feature,
  InstalledUse,
  Outbox,
  Scope,
  Service,
  ServiceContext,
  WiredRead,
  WiredTx,
  Worker,
  WorkerContext,
  WriteTx,
} from '@heynixie/kernel';
import { search } from '@heynixie/search';
import {
  MESSAGE_SHORT_ID_PREFIX,
  TEXT_TYPE,
  THREADS_SERVICE,
  THREAD_KINDS,
  THREAD_SUBJECT_TYPE,
} from '../constants.ts';
import { text } from '../messages/own-types.ts';
import { readDelivered } from '../messages/read-delivered.ts';
import { readWasTyped } from '../messages/read-was-typed.ts';
import { writeDelivery } from '../messages/write-delivery.ts';
import type { DeliveryFacts, WakeLimit } from '../messages/write-delivery.ts';
import { writeLateResult } from '../messages/write-late-result.ts';
import { buildReadRecord } from '../record/build-read-record.ts';
import type { ReadRecordOperation } from '../record/build-read-record.ts';
import { readRecordMessages } from '../record/read-record-messages.ts';
import { RECORD_SEARCH } from '../record/record-search.ts';
import type { ReadRecord } from '../record/types.ts';
import { writeMessageForgotten } from '../record/write-message-forgotten.ts';
import { buildReadRestored } from '../restores/build-read-restored.ts';
import type { ReadRestoredOperation } from '../restores/build-read-restored.ts';
import { writeRestored } from '../restores/write-restored.ts';
import { isRunnable, runnerKey } from '../runners/runner-key.ts';
import type { Runnable } from '../runners/runner-key.ts';
import { pickAllowed } from '../runs/pick-allowed.ts';
import { readThreadsThatMay } from '../runs/read-threads-that-may.ts';
import { writeInterrupted } from '../runs/write-interrupted.ts';
import { writeRunBegan } from '../runs/write-run-began.ts';
import { writeRunStopped } from '../runs/write-run-stopped.ts';
import { THREADS_MIGRATIONS } from '../schema/threads-migrations.ts';
import { readThreadRow } from '../state/read-thread-row.ts';
import { THREADS_PROJECTION } from '../state/threads-projection.ts';
import { createForgetWatch } from '../steps/create-forget-watch.ts';
import { readNextThread } from '../steps/read-next-thread.ts';
import { runStep } from '../steps/run-step.ts';
import type { RunningStep, StepDeps } from '../steps/run-step.ts';
import { writeHeardWords } from '../steps/write-heard-words.ts';
import { writeSaid } from '../steps/write-said.ts';
import { writeTaken } from '../steps/write-taken.ts';
import { readOwnThread } from '../thread/read-own-thread.ts';
import { writeThreadFinished } from '../thread/write-thread-finished.ts';
import { writeThreadOpened } from '../thread/write-thread-opened.ts';
import { collectTriggerListings } from '../triggers/collect-trigger-listings.ts';
import { collectTriggers } from '../triggers/collect-triggers.ts';
import type { KnownTriggers } from '../triggers/collect-triggers.ts';
import { readMayStop } from '../triggers/read-may-stop.ts';
import { readNewGrant } from '../triggers/read-new-grant.ts';
import { readWaitRefusal } from '../triggers/read-wait-refusal.ts';
import { readWaitRow } from '../triggers/read-wait-row.ts';
import { readWaitView } from '../triggers/read-wait-view.ts';
import type { Heard, TriggerDeps } from '../triggers/types.ts';
import { WAITS_PROJECTION } from '../triggers/waits-projection.ts';
import { writeFiring } from '../triggers/write-firing.ts';
import { writeWaitSet } from '../triggers/write-wait-set.ts';
import { writeWaitStopped } from '../triggers/write-wait-stopped.ts';
import { writeWaitsChecked } from '../triggers/write-waits-checked.ts';
import type {
  AnyMessageType,
  FileRefusal,
  GiveFiles,
  GivenFiles,
  ThreadsScope,
  ThreadsTables,
  TriggerListing,
} from '../types.ts';
import { attachKey, pickAttachable } from './attach-key.ts';
import type { ThreadsPorts } from './attach-key.ts';
import { collectFileTypes } from './collect-file-types.ts';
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

  // How long nothing may offer a wait's trigger before the wait is marked broken and its waiter is
  // told. A day by default, so a restart that leaves a feature out for a while tells nobody.
  readonly sourceGoneMs?: number;

  // Offers threads.read, which reads the record and searches it, and needs search.create() in the
  // plan. Left out, nothing reads the record but the user's own view.
  readonly isRecordSearchable?: true;

  // Opens the files a message names to the thread that gets it. Left out, a text that names a file
  // is refused, and start refuses a feature's message type that marks one.
  readonly giveFiles?: GiveFiles;
}

// oxlint-disable-next-line typescript/consistent-type-definitions -- an interface has no index signature, so it fails the operation map
type ThreadsOperations = {
  readonly 'threads.read-restored': ReadRestoredOperation;
};

// With a searchable record. A table names threads.read only when the service offers it, so the
// service's type says which.
export type RecordOperations = ThreadsOperations & {
  readonly 'threads.read': ReadRecordOperation;
};

export interface ThreadsService<Ops extends ThreadsOperations = ThreadsOperations> extends Service<
  typeof THREADS_SERVICE,
  Feature<ThreadsScope, Ops>
> {
  readonly owner: Feature<ThreadsScope, Ops>;

  // Takes the kernel's late notices.
  readonly outbox: Outbox;

  // What the thread may wait for now: the triggers of its kind's column that its run and its
  // starter were given, and that an installed feature offers. None for a thread nixie doesn't know.
  readonly readTriggers: (wired: WiredRead, threadID: string) => Promise<readonly TriggerListing[]>;

  // One page of any thread's record, as the user's own view shows it, for the distribution to hand to
  // a feature as a port. A thread nixie doesn't know has none.
  readonly readRecord: ReadRecord;

  // Whether the user typed the whole text in one part of one of their newest 50 messages on the
  // action's last thread. Words they pasted, or that a runner heard, never count.
  readonly wasTyped: (
    wired: WiredRead,
    action: Pick<ActionOrigin, 'cause'>,
    text: string,
  ) => Promise<boolean>;
}

// A hold or its release is an event on this subject, so a thread a release frees steps at once.
const HOLD_SUBJECT_TYPE = 'kernel.hold';
const STEP_EVERY_MS = 60_000;
const STEP_BACK_OFF_MS = 1000;
const WAITS_EVERY_MS = 15 * 60_000;
const FORGETS_EVERY_MS = 60_000;
const RESTORES_EVERY_MS = 60 * 60_000;
const SOURCE_GONE_MS = 24 * 60 * 60_000;

// The threads service. Each call builds its own kit, so every host turns on a fresh one.
export function createThreadsService(
  options: ThreadsOptions & { readonly isRecordSearchable: true },
): ThreadsService<RecordOperations>;

export function createThreadsService(options: ThreadsOptions): ThreadsService;

export function createThreadsService(
  options: ThreadsOptions,
): ThreadsService<RecordOperations> | ThreadsService {
  const times = options.wakeLimit.times;

  if (!Number.isInteger(times) || times < 1) {
    throw new Error(`wakeLimit.times is ${String(times)}; give a whole number of 1 or more`);
  }

  const record = options.isRecordSearchable === true ? search.use(RECORD_SEARCH) : null;

  const kit = defineFeature<ThreadsTables>()({
    name: THREADS_SERVICE,
    subjects: {
      thread: { shortIDPrefix: 'thr' },
      message: { shortIDPrefix: MESSAGE_SHORT_ID_PREFIX },
      wait: { shortIDPrefix: 'wai' },
      restore: { shortIDPrefix: 'rst', neverForgotten: true },
    },
    migrations: THREADS_MIGRATIONS,
    uses: record === null ? {} : { record },
  });

  // The steps running now, by thread. One process holds the store, so memory is enough of a claim.
  const steps = new Map<string, RunningStep>();

  // The threads whose last step failed, the longest ago first. Each waits behind the other ready
  // threads until it steps without failing.
  const failed = new Set<string>();

  // Every type installed, known from the check of the uses, and every trigger and operation, known
  // from the start.
  const known: {
    types: ReadonlyMap<string, AnyMessageType>;
    fileTypes: ReadonlyMap<string, GivenFiles['schema']>;
    findOperation: ServiceContext['findOperation'];
    triggers: KnownTriggers;
  } = {
    types: new Map(),
    fileTypes: new Map(),
    findOperation: () => null,
    triggers: { offers: new Map(), waiters: new Map() },
  };

  const isTrigger = (name: string) => known.triggers.offers.has(name);

  const facts: DeliveryFacts = {
    userID: options.userID,
    isForUser: (type) => known.types.get(type)?.isForUser === true,
    hasWords: (type) => known.types.get(type)?.hasWords === true,
    wakeLimit: options.wakeLimit,
    findFileSchema: (type) => known.fileTypes.get(type) ?? null,
    findOutputSchema: (operation) =>
      options.giveFiles === undefined ? null : (known.findOperation(operation)?.output ?? null),
    giveFiles: options.giveFiles ?? refuseTextFiles,
  };

  // A step that is running hears at once, once the end of its run has committed.
  const abortAfterCommit = (tx: WriteTx<ThreadsScope>, threadID: string) => {
    const step = steps.get(threadID);

    tx.afterCommit(() => {
      step?.over.abort();
    });
  };

  const triggerDeps: TriggerDeps = {
    operationsFor: options.operationsFor,
    getKnown: () => known.triggers,

    // A refused delivery declines, so what onFired opened for it rolls back with it.
    hear: kit.port(async (tx, request): Promise<Heard | Declined<Heard>> => {
      const waiting = request.waiter.waiting;

      const threadID = await waiting
        .getBinding()
        .runPort(tx.wired, (own) => waiting.options.onFired(own, request.fired));

      if (threadID === null) {
        return { kind: 'skipped' };
      }

      const delivered = await writeDelivery(tx, facts, {
        threadID,
        sender: request.sender,
        type: request.type,
        delivery: request.delivery,
      });

      return delivered.kind === 'accepted'
        ? { kind: 'delivered', threadID, delivered }
        : declined<Heard>({ kind: 'refused', threadID, refused: delivered.kind });
    }),
  };

  const ports: ThreadsPorts = {
    deliver: kit.port((tx, request) => writeDelivery(tx, facts, request)),
    fire: kit.port((tx, request) => writeFiring(tx, triggerDeps, request)),
    readMayStop: kit.readPort((tx, query) => readMayStop(tx, triggerDeps, options.userID, query)),
    setWait: kit.port((tx, feature, wait) => writeWaitSet(tx, triggerDeps, feature, wait)),
    checkWait: kit.readPort(async (tx, feature, wait) => {
      const grant = await readNewGrant(tx, options.operationsFor, feature, wait);

      return readWaitRefusal(tx, triggerDeps, grant, wait);
    }),
    stopWait: kit.port(async (tx, feature, key) => {
      const row = await readWaitRow(tx, feature, key);

      if (row !== null) {
        await writeWaitStopped(tx, triggerDeps, row);
      }
    }),
    readWait: kit.readPort((tx, feature, key) => readWaitView(tx, triggerDeps, feature, key)),
    readThread: kit.readPort(async (tx, threadID) => {
      const thread = await readThreadRow(tx, threadID);

      return thread === null ? null : { kind: thread.kind, state: thread.state };
    }),
    readDelivered: kit.readPort(readDelivered),
    readThreadsThatMay: kit.readPort((tx, operations) =>
      readThreadsThatMay(tx, options.operationsFor, isTrigger, operations),
    ),
    open: kit.port((tx, opening) => writeThreadOpened(tx, options.operationsFor, opening)),
    begin: kit.port((tx, beginning) => writeRunBegan(tx, options.operationsFor, beginning)),
    finish: kit.port(async (tx, finishing) => {
      await writeThreadFinished(tx, finishing);

      abortAfterCommit(tx, finishing.threadID);
    }),
    stop: kit.port(async (tx, finishing) => {
      const run = await writeRunStopped(tx, facts, finishing);

      abortAfterCommit(tx, finishing.threadID);

      return run;
    }),
    interrupt: kit.port(async (tx, feature, threadID) => {
      const thread = await readThreadRow(tx, threadID);

      if (thread?.feature !== feature) {
        return false;
      }

      const step = steps.get(threadID);

      const isKept = await writeInterrupted(tx, { thread, isRunning: step !== undefined });

      if (isKept) {
        tx.afterCommit(() => {
          step?.interrupt.abort();
        });
      }

      return true;
    }),
    readAllowed: kit.readPort(async (tx, threadID) => {
      const thread = await readThreadRow(tx, threadID);

      return thread === null ? null : pickAllowed(thread, options.operationsFor, isTrigger);
    }),
    readRecord: kit.readPort(async (tx, feature, read) => {
      await readOwnThread(tx, feature, read.threadID);

      return readRecordMessages(tx, read, known.types);
    }),
    forgetMessage: kit.port(writeMessageForgotten),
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
  const hear = kit.port(writeHeardWords);
  const projections = [kit.projection(THREADS_PROJECTION), kit.projection(WAITS_PROJECTION)];
  const sourceGoneMs = options.sourceGoneMs ?? SOURCE_GONE_MS;

  const waitsWorker = kit.worker({
    name: 'waits',
    everyMs: WAITS_EVERY_MS,
    work: (ctx) => ctx.write((tx) => writeWaitsChecked(tx, triggerDeps, sourceGoneMs)),
  });

  // What a restore cut is noted before any step changes it, so every runner's worker waits for this.
  let noted: Promise<void> | null = null;

  const noteRestored = async (ctx: WorkerContext<ThreadsScope>): Promise<void> => {
    noted ??= ctx.write(writeRestored);

    try {
      await noted;
    } catch (error) {
      noted = null;
      throw error;
    }
  };

  const restoresWorker = kit.worker({
    name: 'restores',
    everyMs: RESTORES_EVERY_MS,

    // The note is taken while the restore still holds nixie.
    runsWhileHeld: true,
    work: noteRestored,
  });

  const forgets = createForgetWatch();

  const forgetsWorker = kit.worker({
    name: 'forgets',
    everyMs: FORGETS_EVERY_MS,

    // A step can run while nixie is paused, and a forget goes on too.
    runsWhileHeld: true,
    wakesOn: { forgets: true },
    work: async (ctx) => {
      const lastForgetSeq = await ctx.read((tx) => tx.readLastForgetSeq());

      forgets.tell(lastForgetSeq);
    },
  });

  const parts: Omit<ThreadsService, 'owner'> = {
    key: THREADS_SERVICE,
    outbox: kit.port((tx, notice) => writeLateResult(tx, facts, notice)),
    readTriggers: kit.readPort(async (tx, threadID) => {
      const thread = await readThreadRow(tx, threadID);

      return thread === null
        ? []
        : collectTriggerListings(
            pickAllowed(thread, options.operationsFor, isTrigger).triggers,
            known.triggers.offers,
          );
    }),
    readRecord: kit.readPort((tx, threadID, query) =>
      readRecordMessages(tx, { threadID, query }, known.types),
    ),
    wasTyped: kit.readPort((tx, action, typed) =>
      readWasTyped(tx, { action, text: typed }, known.types),
    ),
    access: 'feature-code',
    check: (uses) => {
      known.types = collectMessageTypes(uses);
      known.fileTypes = collectFileTypes(known.types);

      const ungivenTypes = options.giveFiles === undefined ? [...known.fileTypes.keys()] : null;

      return findUsesIssue(uses, options.isKindNamed, ungivenTypes);
    },

    // Each trigger takes a row in the capabilities table, which says which kinds may wait for it.
    listRowNames: (uses) => [...collectTriggers(uses).offers.keys()],
    start: (uses, context) => {
      const releases = uses.map((installed) => pickAttachable(installed)[attachKey].attach(ports));

      known.triggers = collectTriggers(uses);
      known.findOperation = context.findOperation;

      // Operations and triggers share the capabilities table, so one name can't be both.
      for (const on of known.triggers.offers.keys()) {
        if (context.findOperation(on) !== null) {
          throw new Error(`${on} names a trigger and an operation; rename one of them`);
        }
      }

      const workers = uses.flatMap((installed): Worker<ThreadsScope>[] => {
        const use: object = installed.use;

        if (!isRunnable(use)) {
          return [];
        }

        const deps: StepDeps = {
          ...pickRunner(use),
          types: known.types,
          wakeLimit: options.wakeLimit.times,
          take,
          say,
          hear,
          forgets,
          operationsFor: options.operationsFor,
          isTrigger,
          makeCapability: (reach, cause, grantOptions) =>
            context.capability(options.actorID, reach, cause, grantOptions),
          openNetwork: context.openNetwork,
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
              await noteRestored(ctx);

              // Threads whose cause was stopped this round, which wait for the next wake.
              const revoked = new Set<string>();

              while (!ctx.closing.aborted) {
                const next = await ctx.read((tx) =>
                  readNextThread(
                    tx,
                    {
                      feature: installed.feature,
                      runsWhileHeld: deps.options.runsWhileHeld,
                    },
                    new Set([...steps.keys(), ...revoked]),
                    failed,
                  ),
                );

                const threadID = next.thread?.thread_id;

                // Another slot may have claimed it while this one read.
                if (threadID === undefined || steps.has(threadID) || ctx.closing.aborted) {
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
        workers: [...workers, waitsWorker, forgetsWorker, restoresWorker],
        works: uses.flatMap((installed) => listStepWork(installed)),
        stop: () => {
          for (const release of releases) {
            release();
          }

          return Promise.resolve([]);
        },
      };
    },
  };

  const readRestored = kit.operation(buildReadRestored());

  if (record === null) {
    const operations = { 'threads.read-restored': readRestored };

    return { ...parts, owner: kit.feature({ operations, projections }) };
  }

  const read = kit.operation(
    buildReadRecord(record, () => [
      TEXT_TYPE,
      ...[...known.types].flatMap(([name, type]) => (type.hasWords === true ? [name] : [])),
    ]),
  );

  const operations = { 'threads.read': read, 'threads.read-restored': readRestored };

  return { ...parts, owner: kit.feature({ operations, projections }) };
}

// Stands in for a giveFiles the distribution leaves out. Start lets no type but text mark a file then.
function refuseTextFiles(_wired: WiredTx, request: GivenFiles): Promise<FileRefusal | null> {
  const [fileID] = text.value.parse(request.value).fileIDs ?? [];
  const refusal: FileRefusal | null = fileID === undefined ? null : { kind: 'no-file', fileID };

  return Promise.resolve(refusal);
}

// The runner's feature binding and options, read once the host has bound the use.
function pickRunner(use: Runnable<Scope>): Pick<StepDeps, 'binding' | 'options'> {
  const runner = use[runnerKey];

  return { binding: runner.getBinding(), options: runner.options };
}

// What the rules know the steps of a runner by when they go outside.
function listStepWork(installed: InstalledUse): readonly Effect[] {
  const use: object = installed.use;

  return isRunnable(use) && use[runnerKey].options.reaches !== undefined
    ? [`${installed.feature}.step`]
    : [];
}
