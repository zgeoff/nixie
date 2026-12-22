import {
  EVENTS_OWNER,
  buildOwnedProjections,
  openEventLog,
  openLocalKeyRing,
} from '@heynixie/events';
import { createTestStore } from '@heynixie/storage/test-utils';
import type { TestStore } from '@heynixie/storage/test-utils';
import invariant from 'tiny-invariant';
import { createCauseGrants } from '../../act/create-cause-grants.ts';
import { createPreparesInFlight } from '../../act/create-prepares-in-flight.ts';
import type {
  EventLog,
  PayloadRead,
  Projection,
  Store,
  SubjectRef,
  WriteTransaction,
} from '../../core-tier/types.ts';
import { createFailureRecorder } from '../../failures/create-failure-recorder.ts';
import { wiredKey } from '../../feature-kit/wired-key.ts';
import { createInstalledOperations } from '../../host/create-installed-operations.ts';
import type {
  KernelContext,
  KernelParts,
  KernelWriteTx,
  Notices,
  Questions,
  Sends,
} from '../../kernel-parts.ts';
import { createNotices } from '../../notices/create-notices.ts';
import { NOTICES_PROJECTION } from '../../notices/notices-projection.ts';
import { KERNEL_OWNER } from '../../schema/kernel-owner.ts';
import type { KernelTables } from '../../schema/kernel-tables.ts';
import { mintShortID } from '../../transactions/mint-short-id.ts';
import type { LateNotice, OutboxReceipt, WiredTx } from '../../types.ts';
import { createQuestions } from '../create-questions.ts';
import { QUESTIONS_PROJECTION } from '../questions-projection.ts';
import type { FakeActions } from './create-fake-actions.ts';
import { createFakeActions } from './create-fake-actions.ts';
import { HARNESS_OWNER } from './harness-owner.ts';
import { seedReceiverWrite } from './seed-action-row.ts';

type ReceiverReply = 'delivered' | 'wait' | 'throw';

interface SendsCall {
  readonly hook: 'onUnknownAnswered' | 'onAttemptAnswered' | 'onQuestionClosed';
  readonly sendID: string;
  readonly detail: unknown;
}

export interface QuestionsTestKernel {
  readonly store: Store;
  readonly clock: { nowMs: number };

  // The database as it would sit on disk, for checks that a value left no trace in it.
  readonly readBytes: () => Uint8Array;
  readonly questions: Questions;
  readonly notices: Notices;
  readonly actions: FakeActions;
  readonly sendsCalls: SendsCall[];
  readonly received: LateNotice[];
  readonly replies: ReceiverReply[];
  readonly write: KernelContext['write'];
  readonly read: KernelContext['read'];
  readonly readEvents: () => Promise<
    readonly { readonly eventID: string; readonly kind: string; readonly subjectID: string }[]
  >;
  readonly readTables: () => Promise<{
    readonly questions: readonly KernelTables['kernel_questions'][];
    readonly notices: readonly KernelTables['kernel_notices'][];
  }>;
  readonly readReceiverWrites: () => Promise<readonly string[]>;
  readonly readPayload: (eventID: string) => Promise<PayloadRead>;
  readonly erasePayloads: (eventIDs: readonly string[]) => Promise<void>;
  readonly eraseSubject: (subject: SubjectRef) => Promise<readonly string[]>;
  readonly rebuild: () => Promise<void>;
  readonly restart: () => QuestionsTestKernel;
}

interface Shared {
  readonly store: TestStore;
  readonly rootKey: Uint8Array;
  readonly clock: { nowMs: number };
  readonly sendsCalls: SendsCall[];
  readonly received: LateNotice[];
  readonly replies: ReceiverReply[];
  readonly actions: FakeActions;
}

// The questions and notices areas on storage's real test store and the real event log, with a fake
// action area and fake sends hooks. restart opens a new log and new areas on the same store.
export async function createQuestionsTestKernel(startMs: number): Promise<QuestionsTestKernel> {
  const store = await createTestStore([EVENTS_OWNER, KERNEL_OWNER, HARNESS_OWNER]);

  const rootKey = crypto.getRandomValues(new Uint8Array(32));

  const shared: Shared = {
    store,
    rootKey,
    clock: { nowMs: startMs },
    sendsCalls: [],
    received: [],
    replies: [],
    actions: createFakeActions(store),
  };

  const kernel = startKernel(shared, QUESTIONS_PROJECTION);

  await store.withWriteTransaction(async (tx) => {
    await openLog(shared, QUESTIONS_PROJECTION).bindKeyRing(tx);
  });

  return kernel;
}

const SHORT_ID_PREFIXES: ReadonlyMap<string, string> = new Map([['kernel.question', 'qst']]);

const ids = {
  uuid: () => crypto.randomUUID(),
  bytes: (count: number) => crypto.getRandomValues(new Uint8Array(count)),
};

function startKernel(
  shared: Shared,
  questionsProjection: Projection<KernelTables>,
): QuestionsTestKernel {
  const store = shared.store;
  const clock = shared.clock;
  const log = openLog(shared, questionsProjection);
  const wired: WiredTx = { [wiredKey]: 'write' };
  const scope = { log, ids, shortIDPrefixes: SHORT_ID_PREFIXES };
  let current: WriteTransaction | null = null;

  const write: KernelContext['write'] = (work) =>
    store.withWriteTransaction(async (tx) => {
      current = tx;

      const ktx: KernelWriteTx = {
        tx,
        db: KERNEL_OWNER.toTables(tx),
        nowMs: clock.nowMs,
        append: async (draft) =>
          log.append(tx, {
            ...draft,
            payload: draft.payload ?? {},
            eventID: ids.uuid(),
            atMs: clock.nowMs,
            actorID: 'system/kernel',
            shortID: await mintShortID(tx, scope, draft.subject),
          }),
        newID: ids.uuid,
        afterCommit: (hook) => {
          tx.queueCommitHook(hook);
        },
        wired,
        wire: () => wired,
        scrubText: (text) => text,
      };

      try {
        return await work(ktx);
      } finally {
        current = null;
      }
    });

  const read: KernelContext['read'] = (work) =>
    store.withReadTransaction((tx) =>
      work({ tx, db: KERNEL_OWNER.toTables(tx), nowMs: clock.nowMs }),
    );

  const sends: Sends = {
    collect: () => {
      throw new Error('the questions tests collect no sends');
    },
    flush: () => Promise.resolve([]),
    wake: () => {},
    writeRestored: () => Promise.resolve(),
    discard: () => {},
    waitForOutcome: () => Promise.resolve(null),
    abandonForCause: () => Promise.resolve(0),
    abandonForForget: () => Promise.resolve(0),
    onUnknownAnswered: (_ktx, sendID, answer) => {
      shared.sendsCalls.push({ hook: 'onUnknownAnswered', sendID, detail: answer });

      return Promise.resolve();
    },
    onAttemptAnswered: (_ktx, sendID, answer) => {
      shared.sendsCalls.push({ hook: 'onAttemptAnswered', sendID, detail: answer });

      return Promise.resolve();
    },
    onQuestionClosed: (_ktx, sendID, state, by) => {
      if (sendID === 'send-broken') {
        return Promise.reject(new Error('sends could not close send-broken'));
      }

      shared.sendsCalls.push({ hook: 'onQuestionClosed', sendID, detail: { state, by } });

      return Promise.resolve();
    },
    sweep: async () => {},
    start: () => {},
    stop: async () => {},
  };

  const outbox = async (_wired: WiredTx, notice: LateNotice): Promise<OutboxReceipt> => {
    const reply = shared.replies.shift() ?? 'delivered';

    invariant(current !== null, 'the outbox runs inside a write');

    await seedReceiverWrite(current, notice.actionID);

    if (reply === 'wait') {
      return { kind: 'wait', reason: 'the thread is busy' };
    }

    if (reply === 'throw') {
      throw new Error('the receiver broke');
    }

    shared.received.push(notice);

    return { kind: 'delivered' };
  };

  let areas: { questions: Questions; notices: Notices } | null = null;

  const context: KernelContext = {
    store,
    log,
    clock: { now: () => clock.nowMs, sleep: async () => {} },
    ids,
    policy: () =>
      Promise.resolve({
        kind: 'deny',
        reason: { text: 'the questions tests ask no policy', credits: [] },
      }),
    policyTimeoutMs: 1000,
    resultsKeptMs: null,
    scrubText: (text) => text,
    operations: createInstalledOperations({
      fixed: new Map(),
      bringers: [],
      taken: new Set(),
      owners: new Map(),
    }),
    inputChecks: [],
    outbox: { get: () => outbox },
    readFileFacts: () => Promise.resolve(null),
    signal: new AbortController().signal,
    grants: createCauseGrants(),
    allHeld: { isHeld: false },
    prepares: createPreparesInFlight(),
    failures: createFailureRecorder({
      clock: { now: () => clock.nowMs, sleep: async () => {} },
      scrubText: (text) => text,
      onFailure: () => {},
    }),
    write,
    read,
  };

  const parts: KernelParts = () => {
    invariant(areas !== null, 'the parts are read only inside a call');

    return {
      actions: shared.actions.bind(context, parts),
      questions: areas.questions,
      sends,
      notices: areas.notices,
    };
  };

  areas = { questions: createQuestions(context, parts), notices: createNotices(context, parts) };

  return {
    store,
    clock,
    readBytes: () => shared.store.readBytes(),
    questions: areas.questions,
    notices: areas.notices,
    actions: shared.actions,
    sendsCalls: shared.sendsCalls,
    received: shared.received,
    replies: shared.replies,
    write,
    read,
    readEvents: async () => {
      const envelopes = await store.withReadTransaction((tx) => log.read(tx, { limit: 1000 }));

      return envelopes.map((envelope) => ({
        eventID: envelope.eventID,
        kind: envelope.kind,
        subjectID: envelope.subject.id,
      }));
    },
    readTables: () =>
      store.withReadTransaction(async (tx) => {
        const db = KERNEL_OWNER.toTables(tx);

        return {
          questions: await db
            .selectFrom('kernel_questions')
            .selectAll()
            .orderBy('question_id')
            .execute(),
          notices: await db.selectFrom('kernel_notices').selectAll().orderBy('notice_id').execute(),
        };
      }),
    readPayload: (eventID) => store.withReadTransaction((tx) => log.readPayload(tx, eventID)),
    readReceiverWrites: () =>
      store.withReadTransaction(async (tx) => {
        const rows = await HARNESS_OWNER.toTables(tx)
          .selectFrom('test_receiver_writes')
          .select('notice_action_id')
          .execute();

        return rows.map((row) => row.notice_action_id);
      }),
    eraseSubject: async (subject) => {
      const erased = await store.withWriteTransaction((tx) =>
        log.erase(tx, { subject }, { actorID: 'system/test', atMs: clock.nowMs }),
      );

      return erased.erasedEventIDs;
    },
    erasePayloads: async (eventIDs) => {
      await store.withWriteTransaction(async (tx) => {
        for (const eventID of eventIDs) {
          await log.erase(tx, { eventID }, { actorID: 'system/test', atMs: clock.nowMs });
        }
      });
    },
    rebuild: async () => {
      const next = openLog(shared, {
        ...questionsProjection,
        version: `${questionsProjection.version}-rebuilt`,
      });

      await store.withWriteTransaction(async (tx) => {
        await next.syncProjections(tx);
      });
    },
    restart: () => startKernel(shared, questionsProjection),
  };
}

function openLog(shared: Shared, questions: Projection<KernelTables>): EventLog {
  return openEventLog({
    keyRing: openLocalKeyRing(shared.rootKey),
    ids,
    projections: [buildOwnedProjections(KERNEL_OWNER, [questions, NOTICES_PROJECTION])],
    inMemory: [],
  });
}
