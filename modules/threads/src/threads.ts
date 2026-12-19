import { defineFeature } from '@heynixie/kernel';
import type { Feature, InstalledUse, Outbox, Service, Worker } from '@heynixie/kernel';
import { searchable } from '@heynixie/search';
import { attachKey, readAttachable } from './attach-key.ts';
import type { Attachable, ThreadsPorts } from './attach-key.ts';
import {
  MESSAGE_SHORT_ID_PREFIX,
  RULE_KINDS,
  RULE_SUBJECT_TYPE,
  THREADS_SERVICE,
  THREAD_KINDS,
  THREAD_SUBJECT_TYPE,
} from './constants.ts';
import { makeCollectFileIDs } from './messages/make-collect-file-ids.ts';
import { OWN_TYPES } from './messages/own-types.ts';
import { writeDelivery } from './messages/write-delivery.ts';
import type { DeliveryRules } from './messages/write-delivery.ts';
import { writeLateResult } from './messages/write-late-result.ts';
import { buildReadRecord } from './operations/build-read-record.ts';
import { readRecordMessages } from './record/read-record-messages.ts';
import { THREADS_SEARCHABLE } from './record/threads-searchable.ts';
import { writeMessageForgotten } from './record/write-message-forgotten.ts';
import { writeSaid } from './record/write-said.ts';
import { isRunnable, runnerKey } from './runner-key.ts';
import { pickReach } from './runs/pick-reach.ts';
import { readOwnThread } from './runs/read-own-thread.ts';
import { writeRunBegan } from './runs/write-run-began.ts';
import { writeRunEnded } from './runs/write-run-ended.ts';
import { writeThreadOpened } from './runs/write-thread-opened.ts';
import { THREADS_MIGRATIONS } from './schema/threads-migrations.ts';
import { readThreadRow } from './state/read-thread-row.ts';
import { THREADS_PROJECTION } from './state/threads-projection.ts';
import { readNextThread } from './steps/read-next-thread.ts';
import { runStep } from './steps/run-step.ts';
import type { RunningStep } from './steps/run-step.ts';
import { writeTaken } from './steps/write-taken.ts';
import { createTriggerParts } from './triggers/create-trigger-parts.ts';
import type { MayWait } from './triggers/create-trigger-parts.ts';
import type { TriggerListing } from './triggers/types.ts';
import { WAITS_PROJECTION } from './triggers/waits-projection.ts';
import type { AnyMessageType, GiveFiles, ThreadsScope, ThreadsTables } from './types.ts';
import { readLiveRules } from './wakes/read-live-rules.ts';
import { WAKE_RULES_PROJECTION } from './wakes/wake-rules-projection.ts';
import { writeRuleSet } from './wakes/write-rule-set.ts';
import { writeWakes } from './wakes/write-wakes.ts';

export interface ThreadsOptions {
  // The actor every thread acts as.
  readonly actorID: string;

  // The actor whose messages read as the user's. Every other actor is named for what it is.
  readonly userID: string;

  // The operations in a kind's column of the capabilities table.
  readonly operationsFor: (kind: string) => readonly string[];

  // How many times in a row threads may wake each other, and the thread told when they pass it.
  readonly exchange: Pick<DeliveryRules, 'limit' | 'tells'>;

  // Lets messages carry files: files().give. Left out, a message that names one isn't delivered.
  readonly giveFiles?: GiveFiles;

  // Whether a kind of caller, such as tasks or you, may wait for a trigger, by its full name. Left
  // out, nobody may.
  readonly mayWait?: MayWait;

  // Offers threads.read, and needs search() in the plan. Left out, nothing reads the record.
  readonly isRecordSearchable?: true;
}

// oxlint-disable-next-line typescript/consistent-type-definitions -- an interface has no index signature, so it fails the operation map
export type ThreadsOperations = {
  // Only when the record is searchable. A capability that asks for it without that can't be made.
  readonly 'threads.read'?: ReturnType<typeof buildReadRecord>;
};

type ThreadsOwner = Feature<ThreadsScope, ThreadsOperations>;

export interface ThreadsService extends Service<typeof THREADS_SERVICE, ThreadsOwner> {
  readonly owner: ThreadsOwner;

  // Takes the kernel's late notices.
  readonly outbox: Outbox;

  // What a kind of caller may wait for now, for the surface that offers it.
  readonly listTriggers: (kind: string) => readonly TriggerListing[];
}

const STEP_EVERY_MS = 60_000;
const STEP_BACK_OFF_MS = 1000;

// The threads service. Each call builds its own kit, so every host turns on a fresh one.
export function threads(options: ThreadsOptions): ThreadsService {
  const record = options.isRecordSearchable === true ? searchable(THREADS_SEARCHABLE) : null;

  const kit = defineFeature<ThreadsTables>()({
    name: THREADS_SERVICE,
    subjects: {
      thread: { shortIDPrefix: 'h' },
      message: { shortIDPrefix: MESSAGE_SHORT_ID_PREFIX },
      rule: { shortIDPrefix: 'z' },
      wait: { shortIDPrefix: 'g' },
    },
    migrations: THREADS_MIGRATIONS,
    uses: record === null ? {} : { record },
  });

  // The steps running now, by thread. One process holds the store, so memory is enough of a claim.
  const steps = new Map<string, RunningStep>();

  const fileFields = makeCollectFileIDs();

  // Every type installed, known once the service starts.
  const known: { types: ReadonlyMap<string, AnyMessageType> } = { types: new Map() };

  const deliveryRules: DeliveryRules = {
    ...options.exchange,
    userID: options.userID,
    isForUser: (type) => known.types.get(type)?.isForUser === true,
    collectFileIDs: fileFields.collect,
    giveFiles: options.giveFiles ?? null,
  };

  const triggers = createTriggerParts(options.mayWait ?? (() => false));

  // An ended run's step hears at once, once the end has committed.
  const ports: ThreadsPorts = {
    triggers: {
      fire: kit.port(triggers.fire),
      readWaits: kit.readPort(triggers.readWaits),
      setWait: kit.port(triggers.setWait),
      checkWait: kit.readPort(triggers.checkWait),
      stopWait: kit.port(triggers.stopWait),
      readWait: kit.readPort(triggers.readWait),
    },
    wakeRules: {
      set: kit.port(writeRuleSet),
      cancel: kit.port(async (tx, source: string, ruleID: string) => {
        const live = await readLiveRules(tx, source);

        if (!live.some((rule) => rule.ruleID === ruleID)) {
          return false;
        }

        await tx.append({
          kind: RULE_KINDS.cancelled,
          subject: { type: RULE_SUBJECT_TYPE, id: ruleID },
        });

        return true;
      }),
      readRules: kit.readPort(readLiveRules),
      resolveWakes: kit.port(writeWakes),
    },
    deliver: kit.port((tx, request) => writeDelivery(tx, deliveryRules, request)),
    readThread: kit.readPort(async (tx, threadID) => {
      const thread = await readThreadRow(tx, threadID);

      return thread === null ? null : { kind: thread.kind, state: thread.state };
    }),
    open: kit.port((tx, owner, thread) =>
      writeThreadOpened(tx, owner, thread, options.operationsFor),
    ),
    begin: kit.port((tx, feature, threadID, run) =>
      writeRunBegan(tx, { feature, threadID, run }, options.operationsFor),
    ),
    readReach: kit.readPort(async (tx, threadID) => {
      const thread = await readThreadRow(tx, threadID);

      return thread === null ? null : pickReach(thread, options.operationsFor);
    }),
    readRun: kit.readPort(async (tx, threadID) => {
      const thread = await readThreadRow(tx, threadID);

      const type = thread?.run_type ?? null;
      const id = thread?.run_id ?? null;

      return type === null || id === null ? null : { type, id };
    }),
    end: kit.port(async (tx, request) => {
      const thread = await readOwnThread(tx, request.feature, request.threadID);

      await writeRunEnded(tx, deliveryRules, request.threadID, request.leave);

      if (request.isStop && request.leave === 'open' && thread.run_id !== null) {
        await writeDelivery(tx, deliveryRules, {
          threadID: request.threadID,
          sender: THREADS_SERVICE,
          type: 'threads.runStopped',
          delivery: {
            key: `run-stopped:${thread.run_id}`,
            value: { run: { type: thread.run_type, id: thread.run_id } },
            copies: [],
            wake: true,
          },
        });
      }

      const step = steps.get(request.threadID);

      tx.afterCommit(() => {
        step?.over.abort();
      });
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
    readAsking: kit.readPort(async (tx, threadID) => {
      const questions = await tx.db
        .selectFrom('threads_messages')
        .select('message_id')
        .where('from_kind', '=', 'thread')
        .where('from_id', '=', threadID)
        .where('asks', '=', 1)
        .where('is_answered', '=', 0)
        .orderBy('seq')
        .execute();

      return questions.map((question) => question.message_id);
    }),
    readRecord: kit.readPort((tx, threadID, query) =>
      readRecordMessages(tx, threadID, query, known.types),
    ),
    forgetMessage: kit.port(writeMessageForgotten),
    interrupt: kit.port(async (tx, threadID) => {
      const thread = await readThreadRow(tx, threadID);

      const step = steps.get(threadID);

      // A thread that neither steps nor waits has no turn to end.
      if (
        step === undefined &&
        thread?.is_stepping !== 1 &&
        (thread?.next_at_ms ?? null) === null
      ) {
        return;
      }

      await tx.append({
        kind: THREAD_KINDS.interrupted,
        subject: { type: THREAD_SUBJECT_TYPE, id: threadID },
      });

      tx.afterCommit(() => {
        step?.interrupt.abort();
      });
    }),
  };

  const take = kit.port(writeTaken);
  const say = kit.port(writeSaid);

  const owner = kit.feature({
    operations: record === null ? {} : { 'threads.read': kit.operation(buildReadRecord(record)) },
    projections: [
      kit.projection(THREADS_PROJECTION),
      kit.projection(WAKE_RULES_PROJECTION),
      kit.projection(WAITS_PROJECTION),
    ],
  });

  return {
    key: THREADS_SERVICE,
    owner,
    outbox: kit.port((tx, notice) => writeLateResult(tx, deliveryRules, notice)),
    listTriggers: triggers.list,
    access: 'handlers',
    check: (uses) => findUsesIssue(uses, options.operationsFor),
    start: (uses, context) => {
      const attached = uses.map((installed) => ({
        feature: installed.feature,
        use: readAttachable(installed),
      }));

      const releases = attached.map((entry) => entry.use[attachKey].attach(ports));
      const types = collectTypes(attached);

      fileFields.setTypes(types);

      known.types = types;

      triggers.setUses(uses);

      const workers = uses.flatMap((installed): Worker<ThreadsScope>[] => {
        const use: object = installed.use;

        if (!isRunnable(use)) {
          return [];
        }

        const run = use[runnerKey];

        return Array.from({ length: run.options.slots }, (_, slot) =>
          kit.worker({
            name: `${installed.feature}-${String(slot + 1)}`,
            everyMs: STEP_EVERY_MS,
            backOffMs: STEP_BACK_OFF_MS,
            wakesOnCommit: true,

            // It reads the holds itself, so a thread let through goes on while the rest wait.
            runsWhileHeld: true,
            work: async (ctx) => {
              while (!ctx.signal.aborted) {
                const next = await ctx.read((tx) =>
                  readNextThread(tx, installed.feature, new Set(steps.keys())),
                );

                const threadID = next.thread?.thread_id;

                // Another slot may have claimed it while this one read.
                if (threadID === undefined || steps.has(threadID)) {
                  return { nextAtMs: threadID === undefined ? next.nextAtMs : ctx.atMs };
                }

                const running = { over: new AbortController(), interrupt: new AbortController() };

                steps.set(threadID, running);

                try {
                  await runStep(
                    {
                      binding: run.readBinding(),
                      options: run.options,
                      types,
                      take,
                      say,
                      operationsFor: options.operationsFor,
                      makeCapability: (reach, cause, onlyUses) =>
                        context.capability(options.actorID, reach, cause, onlyUses),
                    },
                    ctx,
                    threadID,
                    running,
                  );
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

function findUsesIssue(
  uses: readonly InstalledUse[],
  operationsFor: ThreadsOptions['operationsFor'],
): string | null {
  const runners: string[] = [];

  for (const installed of uses) {
    const use: object = installed.use;

    if (isRunnable(use)) {
      const kind = installed.feature;

      if (operationsFor(kind).length === 0) {
        return `${installed.feature} runs threads of the kind ${kind}, which no row of the capabilities table names`;
      }

      runners.push(installed.feature);
    }
  }

  const repeated = runners.find((feature, index) => runners.indexOf(feature) !== index);

  return repeated === undefined ? null : `${repeated} lists two runners; list one`;
}

interface AttachedUse {
  readonly feature: string;
  readonly use: Attachable;
}

// Each message type under the name it is stored by, so a step can tell what a message says.
function collectTypes(attached: readonly AttachedUse[]): ReadonlyMap<string, AnyMessageType> {
  const own = Object.entries(OWN_TYPES).map(([name, type]) => [`threads.${name}`, type] as const);

  const declared = attached.flatMap((entry) =>
    Object.entries(entry.use[attachKey].types).map(
      ([name, type]) => [`${entry.feature}.${name}`, type] as const,
    ),
  );

  return new Map<string, AnyMessageType>([...own, ...declared]);
}
