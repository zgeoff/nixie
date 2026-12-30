import { defineFeature } from '@heynixie/kernel';
import type {
  Effect,
  InstalledUse,
  ReadTx,
  ServiceContext,
  WiredTx,
  Worker,
  WriteTx,
} from '@heynixie/kernel';
import {
  MESSAGE_SHORT_ID_PREFIX,
  TEXT_TYPE,
  THREADS_SERVICE,
  THREAD_KINDS,
  THREAD_SUBJECT_TYPE,
  WAIT_SUBJECT_TYPE,
} from '../constants.ts';
import { text } from '../messages/own-types.ts';
import { readDelivered } from '../messages/read-delivered.ts';
import { readDeliveriesForUpgrade } from '../messages/read-deliveries-for-upgrade.ts';
import { readWasTyped } from '../messages/read-was-typed.ts';
import { writeDelivery } from '../messages/write-delivery.ts';
import type { DeliveryFacts } from '../messages/write-delivery.ts';
import { writeLateResult } from '../messages/write-late-result.ts';
import { buildReadRecord } from '../record/build-read-record.ts';
import { buildRecordReads } from '../record/build-record-reads.ts';
import { readRecordMessages } from '../record/read-record-messages.ts';
import { resolveRecordPorts } from '../record/resolve-record-ports.ts';
import { writeMessageForgotten } from '../record/write-message-forgotten.ts';
import { buildReadRestored } from '../restores/build-read-restored.ts';
import { writeRestored } from '../restores/write-restored.ts';
import { isRunnable, runnerKey } from '../runners/runner-key.ts';
import { pickAllowed } from '../runs/pick-allowed.ts';
import { readThreadsThatMay } from '../runs/read-threads-that-may.ts';
import { writeInterrupted } from '../runs/write-interrupted.ts';
import { writeLookDue } from '../runs/write-look-due.ts';
import { writeRunBegan } from '../runs/write-run-began.ts';
import { writeRunStopped } from '../runs/write-run-stopped.ts';
import { THREADS_MIGRATIONS } from '../schema/threads-migrations.ts';
import { collectThreadSubjects } from '../state/collect-thread-subjects.ts';
import { readThreadRow } from '../state/read-thread-row.ts';
import { THREADS_PROJECTION } from '../state/threads-projection.ts';
import { readNextThread } from '../steps/read-next-thread.ts';
import { reserveReply } from '../steps/reserve-reply.ts';
import { runStep } from '../steps/run-step.ts';
import type { RunningStep, StepDeps } from '../steps/run-step.ts';
import { writeHeardWords } from '../steps/write-heard-words.ts';
import { writeSaid } from '../steps/write-said.ts';
import { writeTaken } from '../steps/write-taken.ts';
import { readOwnThread } from '../thread/read-own-thread.ts';
import { writeImportedInbox } from '../thread/write-imported-inbox.ts';
import { writeThreadFinished } from '../thread/write-thread-finished.ts';
import type { Finishing } from '../thread/write-thread-finished.ts';
import { writeThreadOpened } from '../thread/write-thread-opened.ts';
import { collectTriggers } from '../triggers/collect-triggers.ts';
import type { KnownTriggers } from '../triggers/collect-triggers.ts';
import { buildListWaits } from '../triggers/operations/build-list-waits.ts';
import { buildStopWait } from '../triggers/operations/build-stop-wait.ts';
import { buildWait } from '../triggers/operations/build-wait.ts';
import { pickExpiresAtMs } from '../triggers/pick-expires-at-ms.ts';
import { readMayStop } from '../triggers/read-may-stop.ts';
import { readTriggerListings } from '../triggers/read-trigger-listings.ts';
import { readWaitCount } from '../triggers/read-wait-count.ts';
import { readWaitRefusal } from '../triggers/read-wait-refusal.ts';
import { readWaitView } from '../triggers/read-wait-view.ts';
import { readWaiterDraft } from '../triggers/read-waiter-draft.ts';
import { readWaitsForUpgrade } from '../triggers/read-waits-for-upgrade.ts';
import { readWhenWords } from '../triggers/read-when-words.ts';
import { runWaitsCheck } from '../triggers/run-waits-check.ts';
import type { TriggerDeps, WaitDefaults } from '../triggers/types.ts';
import { WAITS_PROJECTION } from '../triggers/waits-projection.ts';
import { writeAskerWaitEnd } from '../triggers/write-asker-wait-end.ts';
import { writeAskerWaitSet } from '../triggers/write-asker-wait-set.ts';
import { writeBrokenNotice } from '../triggers/write-broken-notice.ts';
import { writeEndlessWaitsStopped } from '../triggers/write-endless-waits-stopped.ts';
import { writeFiring } from '../triggers/write-firing.ts';
import { writeHearing } from '../triggers/write-hearing.ts';
import { writeImportedWait } from '../triggers/write-imported-wait.ts';
import { writeOwnedWaitsStopped } from '../triggers/write-owned-waits-stopped.ts';
import { writeThreadWaitsStopped } from '../triggers/write-thread-waits-stopped.ts';
import { writeWaiterWaitSet } from '../triggers/write-waiter-wait-set.ts';
import { writeWaitsHandedOn } from '../triggers/write-waits-handed-on.ts';
import type {
  AnyMessageType,
  FileRefusal,
  GivenFiles,
  ThreadsScope,
  ThreadsTables,
} from '../types.ts';
import { isTimeZone } from '../zone/is-time-zone.ts';
import { readMessageZone } from '../zone/read-message-zone.ts';
import { ZONES_PROJECTION } from '../zone/zones-projection.ts';
import { attachKey, pickAttachable } from './attach-key.ts';
import type { ThreadsPorts } from './attach-key.ts';
import { collectFileTypes } from './collect-file-types.ts';
import { collectMessageTypes } from './collect-message-types.ts';
import { findUsesIssue } from './find-uses-issue.ts';
import type { RecordOperations, ThreadsOptions, ThreadsService } from './types.ts';

// A hold or its release is an event on this subject, so a thread a release frees steps at once.
const HOLD_SUBJECT_TYPE = 'kernel.hold';
const STEP_EVERY_MS = 60_000;
const STEP_BACK_OFF_MS = 1000;
const WAITS_EVERY_MS = 15 * 60_000;
const WAITS_BACK_OFF_MS = 60_000;
const SOURCE_GONE_MS = 60 * 60_000;

const WAIT_DEFAULTS: WaitDefaults = {
  windowMs: 15 * 60_000,
  recentMs: 10 * 60_000,
  recentCount: 20,
};

// The threads service. Each call builds its own kit, so every host turns on a fresh one.
export function createThreadsService(
  options: ThreadsOptions &
    Required<Pick<ThreadsOptions, 'scrubText'>> & { readonly isRecordSearchable: true },
): ThreadsService<RecordOperations>;

export function createThreadsService(options: ThreadsOptions): ThreadsService;

export function createThreadsService(
  options: ThreadsOptions,
): ThreadsService<RecordOperations> | ThreadsService {
  const times = options.wakeLimit.times;
  const prepare = options.prepare;

  if (typeof times === 'number' && (!Number.isInteger(times) || times < 0)) {
    throw new Error(`wakeLimit.times is ${String(times)}; give a whole number, or 0 for no limit`);
  }

  const homeZone = options.homeZone ?? 'UTC';

  if (!isTimeZone(homeZone)) {
    throw new Error(`homeZone is ${homeZone}; give an IANA time zone, such as Australia/Sydney`);
  }

  const record = buildRecordReads(options);

  const kit = defineFeature<ThreadsTables>()({
    name: THREADS_SERVICE,
    subjects: {
      thread: { shortIDPrefix: 'thr', forget: 'plain' },
      message: { shortIDPrefix: MESSAGE_SHORT_ID_PREFIX, forget: 'plain' },
      wait: { shortIDPrefix: 'wai', forget: 'plain' },
      restore: { shortIDPrefix: 'rst', forget: 'never' },
    },
    migrations: THREADS_MIGRATIONS,
    uses: record === null ? {} : { record: record.search },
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
    findListing: ServiceContext['findListing'];
    triggers: KnownTriggers;
  } = {
    types: new Map(),
    fileTypes: new Map(),
    findListing: () => null,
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
      options.giveFiles === undefined ? null : (known.findListing(operation)?.output ?? null),
    giveFiles: options.giveFiles ?? refuseTextFiles,
  };

  // A step that is running hears at once, once the end of its run has committed.
  const abortAfterCommit = (tx: WriteTx<ThreadsScope>, threadID: string) => {
    const step = steps.get(threadID);

    tx.afterCommit(() => {
      step?.over.abort();
    });
  };

  const readUserZone = async (tx: ReadTx<ThreadsScope>): Promise<string> => {
    const zone = await readMessageZone(tx, known.types);

    return zone ?? homeZone;
  };

  const triggerDeps: TriggerDeps = {
    operationsFor: options.operationsFor,
    getKnown: () => known.triggers,
    readZone: readUserZone,

    waits: options.waits ?? WAIT_DEFAULTS,
    ...(options.triggerTargets === undefined ? {} : { targets: options.triggerTargets }),
    ...(options.wordRecent === undefined ? {} : { wordRecent: options.wordRecent }),
    tellBroken: kit.port((tx, threadID, broken) => writeBrokenNotice(tx, facts, threadID, broken)),
    hear: kit.port((tx, request) => writeHearing(tx, facts, request)),
  };

  const stopWaitsOfEnded = async (tx: WriteTx<ThreadsScope>, finishing: Finishing) => {
    if (finishing.leave === 'ended') {
      await writeThreadWaitsStopped(tx, triggerDeps, finishing.threadID);
    }
  };

  const ports: ThreadsPorts = {
    deliver: kit.port((tx, request) => writeDelivery(tx, facts, request)),
    fire: kit.port((tx, request) => writeFiring(tx, triggerDeps, request)),
    readMayStop: kit.readPort((tx, query) => readMayStop(tx, triggerDeps, options.userID, query)),
    setWait: kit.port((tx, feature, wait) => writeWaiterWaitSet(tx, triggerDeps, feature, wait)),
    checkWait: kit.readPort(async (tx, feature, wait) => {
      const draft = await readWaiterDraft(tx, options.operationsFor, feature, wait);

      return readWaitRefusal(tx, triggerDeps, draft);
    }),
    pickExpiresAtMs: (when) => pickExpiresAtMs(triggerDeps.getKnown(), when),
    describeWhen: kit.readPort(async (tx, when) => {
      const zone = await readUserZone(tx);

      return readWhenWords(tx, triggerDeps, when, zone);
    }),
    stopWait: kit.port((tx, feature, key) =>
      writeOwnedWaitsStopped(tx, triggerDeps, { owner: 'waiter', feature, key }),
    ),
    setAskerWait: kit.port((tx, feature, action, wait) =>
      writeAskerWaitSet(tx, triggerDeps, { feature, action, wait }),
    ),
    endAskerWait: kit.port(writeAskerWaitEnd),
    stopAskerWait: kit.port((tx, feature, key) =>
      writeOwnedWaitsStopped(tx, triggerDeps, { owner: 'asker', feature, key }),
    ),
    readWaitCount: kit.readPort(async (tx, feature, threadID) => {
      await readOwnThread(tx, feature, threadID);

      return readWaitCount(tx, triggerDeps, threadID);
    }),
    stopEndlessWaits: kit.port(async (tx, feature, threadID) => {
      await readOwnThread(tx, feature, threadID);

      return writeEndlessWaitsStopped(tx, triggerDeps, threadID);
    }),
    readWait: kit.readPort((tx, feature, key) => readWaitView(tx, triggerDeps, feature, key)),
    readThread: kit.readPort(async (tx, threadID) => {
      const thread = await readThreadRow(tx, threadID);

      return thread === null
        ? null
        : { kind: thread.kind, state: thread.state, startedBy: thread.started_by };
    }),
    readDelivered: kit.readPort(readDelivered),
    readThreadsThatMay: kit.readPort((tx, operations) =>
      readThreadsThatMay(tx, options.operationsFor, isTrigger, operations),
    ),
    open: kit.port((tx, opening) => writeThreadOpened(tx, options.operationsFor, opening)),
    begin: kit.port((tx, beginning) => writeRunBegan(tx, options.operationsFor, beginning)),
    finish: kit.port(async (tx, finishing) => {
      const run = await writeThreadFinished(tx, finishing);

      await stopWaitsOfEnded(tx, finishing);

      abortAfterCommit(tx, finishing.threadID);

      return run;
    }),
    stop: kit.port(async (tx, finishing) => {
      const run = await writeRunStopped(tx, facts, finishing);

      await stopWaitsOfEnded(tx, finishing);

      abortAfterCommit(tx, finishing.threadID);

      return run;
    }),
    interrupt: kit.port(async (tx, feature, threadID, interrupt) => {
      const thread = await readThreadRow(tx, threadID);

      if (thread?.feature !== feature) {
        return false;
      }

      const step = steps.get(threadID);

      const isKept = await writeInterrupted(tx, {
        thread,
        isRunning: step !== undefined,
        options: interrupt,
      });

      if (isKept || interrupt?.stopsCause === true) {
        tx.afterCommit(() => {
          step?.interrupt.abort();
        });
      }

      return true;
    }),
    lookAgain: kit.port(async (tx, threadID) => {
      if (steps.has(threadID)) {
        return false;
      }

      await writeLookDue(tx, threadID);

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

  const stepPorts = {
    take: kit.port(writeTaken),
    reserveReply: kit.port(reserveReply),
    say: kit.port(writeSaid),
    hear: kit.port(writeHeardWords),
  };

  const projections = [
    kit.projection(THREADS_PROJECTION),
    kit.projection(WAITS_PROJECTION),
    kit.projection(ZONES_PROJECTION),
  ];

  const sourceGoneMs = options.sourceGoneMs ?? SOURCE_GONE_MS;

  const waitsWorker = kit.worker({
    name: 'waits',
    everyMs: WAITS_EVERY_MS,
    backOffMs: WAITS_BACK_OFF_MS,

    // A forgotten wait ends in a pause too, and tells its source, so the source's timers stop.
    runsWhileHeld: true,
    wakesOn: { forgets: [WAIT_SUBJECT_TYPE] },
    work: (ctx) => runWaitsCheck(ctx, triggerDeps, sourceGoneMs),
  });

  const noteRestored = kit.port(writeRestored);

  const parts: Omit<ThreadsService, 'owner'> = {
    stopTriggersForInbox: kit.port((tx, id) => writeThreadWaitsStopped(tx, triggerDeps, id)),
    handOnTriggers: kit.port((tx, id, heir) => writeWaitsHandedOn(tx, triggerDeps, id, heir)),
    key: THREADS_SERVICE,
    outbox: kit.port((tx, notice) => writeLateResult(tx, facts, notice)),
    importInbox: kit.port(writeImportedInbox),
    importWait: kit.port(writeImportedWait),
    readUpgradeWaits: kit.readPort(readWaitsForUpgrade),
    readUpgradeDeliveries: kit.readPort(readDeliveriesForUpgrade),
    readTriggers: kit.readPort((tx, threadID) => readTriggerListings(tx, threadID, triggerDeps)),
    ...resolveRecordPorts(kit, () => known.types),
    readCause: kit.readPort(async (tx, threadID) => {
      const thread = await readThreadRow(tx, threadID);

      return thread === null ? [] : collectThreadSubjects(thread);
    }),
    wasTyped: kit.readPort((tx, action, typed) =>
      readWasTyped(tx, { action, text: typed }, known.types),
    ),
    readZone: kit.readPort(readUserZone),
    readZoneSource: kit.readPort(async (tx) => {
      const zone = await readMessageZone(tx, known.types);

      return zone === null ? 'settings' : 'message';
    }),
    access: 'feature-code',
    check: (uses) => {
      known.types = new Map([
        ...(options.recordedMessageTypes ?? []),
        ...collectMessageTypes(uses),
      ]);

      known.fileTypes = collectFileTypes(known.types);

      const ungivenTypes = options.giveFiles === undefined ? [...known.fileTypes.keys()] : null;

      return findUsesIssue(uses, options.isKindNamed, ungivenTypes);
    },

    // Each trigger takes a row in the capabilities table, which says which kinds may wait for it.
    listRowNames: (uses) => [...collectTriggers(uses).offers.keys()],
    start: (uses, context) => {
      const releases = uses.map((installed) => pickAttachable(installed)[attachKey].attach(ports));

      known.triggers = collectTriggers(uses);
      known.findListing = context.findListing;

      // Operations and triggers share the capabilities table, so one name can't be both.
      for (const on of known.triggers.offers.keys()) {
        if (context.findListing(on) !== null) {
          throw new Error(`${on} names a trigger and an operation; rename one of them`);
        }
      }

      const workers = uses.flatMap((installed): Worker<ThreadsScope>[] => {
        const use: object = installed.use;

        if (!isRunnable(use)) {
          return [];
        }

        const runner = use[runnerKey];

        const deps: StepDeps = {
          binding: runner.getBinding(),
          options: runner.options,
          types: known.types,
          wakeLimit: options.wakeLimit,
          ...stepPorts,
          operationsFor: options.operationsFor,
          isTrigger,
          actorID: options.actorID,
          ...(options.resolveWorker === undefined ? {} : { resolveWorker: options.resolveWorker }),
          makeCapability: (actorID, reach, cause, grantOptions) =>
            context.capability(actorID, reach, cause, grantOptions),
          openNetwork: context.openNetwork,
        };

        const userSlots = deps.options.userSlots ?? 0;

        return Array.from({ length: deps.options.slots + userSlots }, (_, slot) =>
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
              // Threads that nothing can step this round, which wait for the next wake.
              const skipped = new Set<string>();

              while (!ctx.closing.aborted) {
                const next = await ctx.read((tx) =>
                  readNextThread(
                    tx,
                    {
                      feature: installed.feature,
                      runsWhileHeld: deps.options.runsWhileHeld,
                      forUser: slot >= deps.options.slots,
                    },
                    new Set([...steps.keys(), ...skipped]),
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

                  if (end !== 'ended') {
                    skipped.add(threadID);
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
        workers: [...workers, waitsWorker],
        ...(prepare === undefined ? {} : { ready: context.write((tx) => prepare(tx.wired)) }),
        onRestored: () => context.write((tx) => noteRestored(tx.wired)),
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

  const common = {
    'threads.read-restored': kit.operation(buildReadRestored()),
    'threads.wait': kit.operation(buildWait(triggerDeps)),
    'threads.list-waits': kit.operation(buildListWaits(triggerDeps)),
    'threads.stop-wait': kit.operation(buildStopWait(triggerDeps)),
  };

  if (record === null) {
    return {
      ...parts,
      owner: kit.feature({
        about: 'read back what was said and done on each thread.',
        operations: common,
        projections,
      }),
    };
  }

  const listWordTypes = () => [
    TEXT_TYPE,
    ...[...known.types].flatMap(([name, type]) => (type.hasWords === true ? [name] : [])),
  ];

  const read = kit.operation(
    buildReadRecord(record.search, listWordTypes, record.scrubText, options.recordLookup),
  );

  return {
    ...parts,
    owner: kit.feature({
      about: 'read back what was said and done on each thread.',
      operations: { 'threads.read': read, ...common },
      projections,
    }),
  };
}

// Stands in for a giveFiles the distribution leaves out. Start lets no type but text mark a file then.
function refuseTextFiles(_wired: WiredTx, request: GivenFiles): Promise<FileRefusal | null> {
  const [fileID] = text.value.parse(request.value).fileIDs ?? [];
  const refusal: FileRefusal | null = fileID === undefined ? null : { kind: 'no-file', fileID };

  return Promise.resolve(refusal);
}

// What the rules know the steps of a runner by when they go outside.
function listStepWork(installed: InstalledUse): readonly Effect[] {
  const use: object = installed.use;

  return isRunnable(use) && use[runnerKey].options.reaches !== undefined
    ? [`${installed.feature}.step`]
    : [];
}
