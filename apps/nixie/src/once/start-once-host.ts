import { existsSync } from 'node:fs';
import { openLocalKeyRing } from '@heynixie/events';
import { defineFeature, done, listOwnerSchemas, startHost } from '@heynixie/kernel';
import type {
  ActionResult,
  Clock,
  Host,
  LateNotice,
  OperationsOf,
  PolicyInput,
  RetryRule,
  Ruling,
} from '@heynixie/kernel';
import { buildOwner } from '@heynixie/storage';
import type { Store } from '@heynixie/storage';
import { openSqliteStore } from '@heynixie/store-sqlite';
import invariant from 'tiny-invariant';
import { z } from 'zod';

export type HoldPoint = 'check' | 'prepare';

export interface OnceHostPlan {
  readonly dataPath: string;
  readonly serviceURL: string;
  readonly atMs: number;
  readonly retry: RetryRule;

  // How long a held call's question stays open, from the time it is asked.
  readonly questionLifetimeMs: number;

  // Where post.dig stops for good, as a slow call does, so a test kills nixie there: in its check,
  // before its prepare began, or in its prepare. A held post of 'hang' always stops in its prepare.
  readonly holdAt: HoldPoint | null;

  // Told each time a read or a dig runs its prepare, each time a dig reaches its hold point, and each
  // late notice the outbox takes.
  readonly onPrepare: (noteID: string) => void;
  readonly onHolding: (at: HoldPoint) => void;
  readonly onNotice: (notice: LateNotice) => void;
  readonly fetch: (url: URL, init: RequestInit) => Promise<Response>;
}

export interface StartedOnceHost {
  readonly host: Host<OperationsOf<readonly [ReturnType<typeof buildPostFeature>]>>;
  readonly store: Store;
  readonly act: (operation: string, input: unknown, once?: string) => Promise<ActionResult>;
}

// What a test reads back of the kernel's actions, sends and questions.
export interface OnceRows {
  readonly actions: readonly {
    readonly action_id: string;
    readonly operation: string;
    readonly state: string;
    readonly once_key: string | null;
  }[];
  readonly reads: readonly { readonly action_id: string; readonly subject_type: string }[];
  readonly sends: readonly {
    readonly send_id: string;
    readonly action_id: string;
    readonly state: string;
    readonly next_attempt_at_ms: number | null;
  }[];
  readonly questions: readonly {
    readonly question_id: string;
    readonly action_id: string;
    readonly reason: string;
    readonly state: string;
    readonly expires_at_ms: number | null;
    readonly expiry_source: string | null;
    readonly description_version: string | null;
  }[];
}

// One key for every process a test starts, so each opens the same log.
const ROOT_KEY = Uint8Array.from({ length: 32 }, (_, index) => index + 11);

// The kernel and one synthetic feature, started on a SQLite file as a distribution starts it, with
// its workers running. The owner holds every operation. A held post is asked about; everything else
// is allowed. Time stands still at the plan's time, so a test sets the time of each start.
export async function startOnceHost(plan: OnceHostPlan): Promise<StartedOnceHost> {
  const mode = existsSync(plan.dataPath) ? 'start' : 'install';

  const opened = await openSqliteStore(plan.dataPath, {
    onCommitHookError: (error) => {
      console.error(error);
    },
  });

  invariant(opened.kind === 'opened', `the store did not open: ${opened.kind}`);

  const feature = buildPostFeature(plan);

  const started = await startHost(
    {
      store: opened.store,
      keyRing: openLocalKeyRing(ROOT_KEY),
      clock: buildStillClock(plan.atMs),
      ids: {
        uuid: () => crypto.randomUUID(),
        bytes: (count) => crypto.getRandomValues(new Uint8Array(count)),
      },
      features: [feature],
      policy: (_tx, input) => Promise.resolve(pickRuling(input, plan)),
      policyTimeoutMs: 5000,
      actors: [{ role: 'owner', label: 'Owner' }],
      outbox: {
        get: () => (_tx, notice) => {
          plan.onNotice(notice);

          return Promise.resolve({ kind: 'delivered' });
        },
      },
      coreSubjects: [],
      bind: () => {},
    },
    { mode },
  );

  invariant(started.kind === 'started', `the host did not start: ${JSON.stringify(started)}`);

  const ownerActor = started.host.actors.get('owner');

  invariant(ownerActor !== undefined, 'the host has no owner actor');

  const owner = started.host.capability(ownerActor, [
    'post.deliver',
    'post.write-note',
    'post.read-note',
    'post.edit-note',
    'post.forget-note',
    'post.held',
    'post.dig',
    'kernel.answer',
  ]);

  return {
    host: started.host,
    store: opened.store,
    act: (operation, input, once) => {
      const options = once === undefined ? {} : { once };

      return owner.actUnchecked(operation, input, options);
    },
  };
}

// Reads the kernel's actions, reads, sends and questions as the kernel last committed them.
export async function readOnceRows(store: Store): Promise<OnceRows> {
  const schema = listOwnerSchemas([]).find((owner) => owner.name === 'kernel');

  invariant(schema !== undefined, 'the kernel has an owner schema');

  const kernel = buildOwner<KernelRows>(schema.name, schema.migrations);

  const rows = await store.withReadTransaction(async (tx) => {
    const tables = kernel.toTables(tx);

    const actions = await tables
      .selectFrom('kernel_actions')
      .select(['action_id', 'operation', 'state', 'once_key'])
      .orderBy('asked_at_ms')
      .orderBy('started_event_id')
      .execute();

    const reads = await tables
      .selectFrom('kernel_action_reads')
      .select(['action_id', 'subject_type'])
      .execute();

    const sends = await tables
      .selectFrom('kernel_sends')
      .select(['send_id', 'action_id', 'state', 'next_attempt_at_ms'])
      .orderBy('committed_event_id')
      .execute();

    const questions = await tables
      .selectFrom('kernel_questions')
      .select([
        'question_id',
        'action_id',
        'reason',
        'state',
        'expires_at_ms',
        'expiry_source',
        'description_version',
      ])
      .execute();

    return { actions, reads, sends, questions };
  });

  return rows;
}

interface KernelRows {
  readonly kernel_actions: OnceRows['actions'][number] & {
    readonly asked_at_ms: number;
    readonly started_event_id: string;
  };
  readonly kernel_action_reads: OnceRows['reads'][number];
  readonly kernel_sends: OnceRows['sends'][number] & { readonly committed_event_id: string };
  readonly kernel_questions: OnceRows['questions'][number];
}

interface PostTables {
  readonly post_notes: { note_id: string; event_id: string };
}

function buildPostFeature(plan: OnceHostPlan) {
  const kit = defineFeature<PostTables>()({
    name: 'post',
    subjects: { note: { shortIDPrefix: 'pst' } },
    migrations: [
      {
        name: 'create-notes',
        up: (db) =>
          db.schema
            .createTable('post_notes')
            .addColumn('note_id', 'text', (column) => column.primaryKey())
            .addColumn('event_id', 'text', (column) => column.notNull())
            .execute(),
      },
    ],
  });

  const deliver = kit.operation({
    description: 'Posts a note to the test service.',
    input: z.object({ text: z.string() }),
    output: z.null(),
    impact: () => ({
      changesData: false,
      undoable: false,
      destinations: [{ kind: 'service', id: 'test-service' }],
      widensAccess: false,
    }),
    describe: (input) => ({ sentence: `Post ${input.text}.`, fields: [] }),
    apply: (tx, input) => tx.send({ text: input.text }),
    send: {
      intent: z.object({ text: z.string() }),
      retry: plan.retry,
      attempt: async (intent, context) => {
        const response = await plan.fetch(new URL('/notes', plan.serviceURL), {
          method: 'POST',
          headers: { 'idempotency-key': context.key },
          body: JSON.stringify(intent),
          signal: context.signal,
        });

        if (!response.ok) {
          throw new Error(`the service answered ${response.status}`);
        }

        return null;
      },
      record: () => Promise.resolve(),
    },
  });

  const writeNote = kit.operation({
    description: 'Writes a note.',
    input: z.object({ text: z.string() }),
    output: z.object({ noteID: z.string() }),
    impact: () => ({ changesData: true, undoable: true, destinations: [], widensAccess: false }),
    describe: (input) => ({ sentence: `Write ${input.text}.`, fields: [] }),
    apply: async (tx, input) => {
      const note = tx.newSubject('post.note');

      await tx.append({ kind: 'post.note-written', subject: note, payload: { text: input.text } });

      return done({ noteID: note.id });
    },
  });

  const readNote = kit.operation({
    description: 'Reads a note.',
    input: z.object({ noteID: z.string() }),
    output: z.object({ text: z.string() }),
    impact: () => ({ changesData: false, undoable: true, destinations: [], widensAccess: false }),
    describe: (input) => ({ sentence: `Read ${input.noteID}.`, fields: [] }),
    prepare: (input, context) => {
      plan.onPrepare(input.noteID);

      return context.read(async (tx) => {
        const row = await tx.db
          .selectFrom('post_notes')
          .select('event_id')
          .where('note_id', '=', input.noteID)
          .executeTakeFirstOrThrow();

        const read = await tx.readPayload(row.event_id);

        invariant(read.kind === 'present', `the note ${input.noteID} is ${read.kind}`);

        return z.object({ text: z.string() }).parse(read.payload).text;
      });
    },
    apply: (_tx, _input, text) => Promise.resolve(done({ text })),
  });

  const editNote = kit.operation({
    description: 'Rewrites a note.',
    input: z.object({ noteID: z.string(), text: z.string() }),
    output: z.null(),
    impact: () => ({ changesData: true, undoable: true, destinations: [], widensAccess: false }),
    describe: (input) => ({ sentence: `Rewrite ${input.noteID}.`, fields: [] }),
    apply: async (tx, input) => {
      await tx.append({
        kind: 'post.note-written',
        subject: { type: 'post.note', id: input.noteID },
        payload: { text: input.text },
      });

      return done(null);
    },
  });

  const forgetNote = kit.operation({
    description: 'Forgets a note.',
    input: z.object({ noteID: z.string() }),
    output: z.null(),
    impact: () => ({ changesData: true, undoable: false, destinations: [], widensAccess: false }),
    describe: (input) => ({ sentence: `Forget ${input.noteID}.`, fields: [] }),
    apply: async (tx, input) => {
      await tx.forget({ type: 'post.note', id: input.noteID });

      return done(null);
    },
  });

  const held = kit.operation({
    description: 'Keeps a post the owner must approve first.',
    input: z.object({ text: z.string() }),
    output: z.object({ text: z.string() }),
    impact: () => ({ changesData: false, undoable: true, destinations: [], widensAccess: false }),
    describe: (input) => ({ sentence: `Hold ${input.text}.`, fields: [] }),
    prepare: (input, context) => {
      if (input.text !== 'hang') {
        return Promise.resolve(undefined);
      }

      // Holds the approval's run open until the host stops, as a slow call does.
      plan.onHolding('prepare');

      const stopped = Promise.withResolvers<undefined>();

      context.signal.addEventListener(
        'abort',
        () => {
          stopped.resolve(undefined);
        },
        { once: true },
      );

      return stopped.promise;
    },
    apply: (_tx, input) => Promise.resolve(done({ text: input.text })),
  });

  const dig = kit.operation({
    description: 'Digs a bed, preparing the work outside first.',
    input: z.object({ bed: z.string() }),
    output: z.object({ bed: z.string() }),
    impact: () => ({ changesData: false, undoable: true, destinations: [], widensAccess: false }),
    describe: (input) => ({ sentence: `Dig ${input.bed}.`, fields: [] }),
    check: () => (plan.holdAt === 'check' ? holdForGood(plan, 'check') : undefined),
    prepare: (input) => {
      plan.onPrepare(input.bed);

      return plan.holdAt === 'prepare' ? holdForGood(plan, 'prepare') : Promise.resolve(undefined);
    },
    apply: (_tx, input) => Promise.resolve(done({ bed: input.bed })),
  });

  const notes = kit.projection({
    name: 'notes',
    version: '1',
    kinds: ['post.note-written'],
    reset: async (db) => {
      await db.deleteFrom('post_notes').execute();
    },
    apply: async (db, event) => {
      await db
        .insertInto('post_notes')
        .values({ note_id: event.subject.id, event_id: event.eventID })
        .onConflict((conflict) =>
          conflict.column('note_id').doUpdateSet({ event_id: event.eventID }),
        )
        .execute();
    },
    forget: async (db, event) => {
      await db.deleteFrom('post_notes').where('note_id', '=', event.subject.id).execute();
    },
  });

  return kit.feature({
    operations: {
      'post.deliver': deliver,
      'post.write-note': writeNote,
      'post.read-note': readNote,
      'post.edit-note': editNote,
      'post.forget-note': forgetNote,
      'post.held': held,
      'post.dig': dig,
    },
    projections: [notes],
  });
}

// Says where it stopped, then never ends, so only a kill gets past it.
function holdForGood(plan: OnceHostPlan, at: HoldPoint): Promise<never> {
  plan.onHolding(at);

  return new Promise<never>(() => {});
}

// A clock whose time never moves: each sleep lasts until its signal aborts, as when a worker wakes.
function buildStillClock(atMs: number): Clock {
  return {
    now: () => atMs,
    sleep: (_durationMs, signal) => {
      const woken = Promise.withResolvers<undefined>();

      signal.addEventListener(
        'abort',
        () => {
          woken.resolve(undefined);
        },
        { once: true },
      );

      if (signal.aborted) {
        woken.resolve(undefined);
      }

      return woken.promise;
    },
  };
}

function pickRuling(input: PolicyInput, plan: OnceHostPlan): Ruling {
  if (input.operation === 'post.held' && input.check.kind === 'new') {
    return {
      kind: 'ask',
      reason: { text: 'the owner checks each held post', credits: [] },
      expiresAtMs: input.atMs + plan.questionLifetimeMs,
    };
  }

  return { kind: 'allow', reason: { text: 'the owner allows the rest', credits: [] } };
}
