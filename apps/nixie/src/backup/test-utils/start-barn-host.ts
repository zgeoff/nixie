import { existsSync } from 'node:fs';
import { EVENTS_OWNER, openLocalKeyRing } from '@heynixie/events';
import { allowAll, defineFeature, done, startHostPlan } from '@heynixie/kernel';
import type { AttemptContext, ProbeResult, RetryRule } from '@heynixie/kernel';
import type { Store } from '@heynixie/storage';
import { openSqliteStore } from '@heynixie/store-sqlite';
import invariant from 'tiny-invariant';
import { z } from 'zod';

export interface BarnPlan {
  readonly path: string;
  readonly atMs: number;
  readonly retry: RetryRule;

  // What the service answers each letter, and each key it was asked under.
  readonly post: (key: string) => Promise<string>;
  readonly probe?: (key: string) => ProbeResult<string>;

  // Wraps the store, so a test can cut a start short.
  readonly wrap?: (store: Store) => Store;
}

const ROOT_KEY = Uint8Array.from({ length: 32 }, (_, index) => index + 9);
const LETTER = z.object({ letter: z.string() });

type Letter = z.infer<typeof LETTER>;

const NOTE = z.object({ note: z.string() });

interface BarnTables {
  readonly barn_notes: { note_id: string; event_id: string };
}

// The kernel on a real file, with one feature that posts letters and keeps notes it can forget.
export async function startBarnHost(plan: BarnPlan) {
  const mode = existsSync(plan.path) ? 'start' : 'install';

  const opened = await openSqliteStore(plan.path, { onCommitHookError: () => {} });

  invariant(opened.kind === 'opened', `the store did not open: ${opened.kind}`);

  const kit = defineFeature<BarnTables>()({
    name: 'barn',
    subjects: { note: { shortIDPrefix: 'n' } },
    migrations: [
      {
        name: 'create-notes',
        up: (db) =>
          db.schema
            .createTable('barn_notes')
            .addColumn('note_id', 'text', (column) => column.primaryKey())
            .addColumn('event_id', 'text', (column) => column.notNull())
            .execute(),
      },
    ],
  });

  const inside = { changesData: true, undoable: true, destinations: [], widensAccess: false };
  const probe = plan.probe;

  const barn = kit.feature({
    projections: [
      kit.projection({
        name: 'notes',
        version: '1',
        kinds: ['barn.noted'],
        reset: async (db) => {
          await db.deleteFrom('barn_notes').execute();
        },
        apply: async (db, event) => {
          await db
            .insertInto('barn_notes')
            .values({ note_id: event.subject.id, event_id: event.eventID })
            .execute();
        },
        forget: () => Promise.resolve(),
      }),
    ],
    operations: {
      'barn.post': kit.operation({
        description: 'Posts a letter.',
        input: LETTER,
        output: z.string(),
        impact: () => ({ ...inside, destinations: [{ kind: 'host', id: 'post.test' }] }),
        describe: (input) => ({ sentence: `Post ${input.letter}`, fields: [] }),
        apply: (tx, input) => tx.send({ letter: input.letter }),
        send: {
          intent: LETTER,
          retry: plan.retry,
          attempt: (_intent, context) => plan.post(context.key),
          ...(probe === undefined
            ? {}
            : {
                probe: (_intent: Letter, context: Pick<AttemptContext, 'key'>) =>
                  Promise.resolve(probe(context.key)),
              }),
          record: (_tx, _intent, outcome) => {
            const posted = outcome.kind === 'done' ? done(outcome.sent ?? 'posted') : undefined;

            return Promise.resolve(posted);
          },
        },
      }),
      'barn.note': kit.operation({
        description: 'Keeps a note.',
        input: NOTE,
        output: z.string(),
        impact: () => inside,
        describe: () => ({ sentence: 'Keep a note', fields: [] }),
        apply: async (tx, input) => {
          const note = tx.newSubject('barn.note');

          await tx.append({ kind: 'barn.noted', subject: note, payload: { note: input.note } });

          return done(note.id);
        },
      }),
      'barn.read': kit.operation({
        description: 'Says whether a note was forgotten.',
        input: NOTE,
        output: z.boolean(),
        impact: () => ({ ...inside, changesData: false }),
        describe: () => ({ sentence: 'Read a note', fields: [] }),
        apply: async (tx, input) => {
          const state = await tx.readSubjectState({ type: 'barn.note', id: input.note });

          return done(state === 'erased');
        },
      }),
      'barn.words': kit.operation({
        description: 'Reads the words of a note, or why they can no longer be read.',
        input: NOTE,
        output: z.string(),
        impact: () => ({ ...inside, changesData: false }),
        describe: () => ({ sentence: 'Read a note', fields: [] }),
        apply: async (tx, input) => {
          const row = await tx.db
            .selectFrom('barn_notes')
            .select('event_id')
            .where('note_id', '=', input.note)
            .executeTakeFirstOrThrow();

          const kept = await tx.readPayload(row.event_id);

          const words = kept.kind === 'present' ? String(kept.payload['note']) : `(${kept.kind})`;

          return done(words);
        },
      }),
    },
  });

  const started = await startHostPlan(
    {
      store: plan.wrap?.(opened.store) ?? opened.store,
      keyRing: openLocalKeyRing(ROOT_KEY),
      clock: {
        now: () => plan.atMs,
        sleep: (waitMs, signal) =>
          new Promise((resolve) => {
            if (waitMs === 0 || signal?.aborted === true) {
              resolve();
            } else {
              signal?.addEventListener('abort', () => {
                resolve();
              });
            }
          }),
      },
      ids: {
        uuid: () => crypto.randomUUID(),
        bytes: (count) => crypto.getRandomValues(new Uint8Array(count)),
      },
      features: [barn],
      policy: allowAll,
      policyTimeoutMs: 5000,
      actors: [{ role: 'owner', label: 'Owner' }],
      outbox: { get: () => () => Promise.resolve({ kind: 'delivered' as const }) },
      coreSubjects: [],
      bind: () => {},
    },
    { mode },
  );

  invariant(started.kind === 'started', `the host did not start: ${JSON.stringify(started)}`);

  const host = started.host;
  const owner = host.actors.get('owner');

  invariant(owner !== undefined, 'the installation keeps its owner');

  const capability = host.capabilityAllExcept(owner, []);

  return {
    store: opened.store,
    readWrappedKeys: () =>
      opened.store.withReadTransaction(async (tx) => {
        const rows = await EVENTS_OWNER.toTables(tx)
          .selectFrom('events_keys')
          .select('wrapped')
          .execute();

        return rows.map((row) => row.wrapped);
      }),
    capability,
    stop: () => host.stop(),
    readSends: async () => {
      const page = await capability.act('kernel.activity', {});

      invariant(page.kind === 'done', 'activity reads');

      return page.value.records.flatMap((record) => record.sends.map((send) => send.outcome));
    },
    readCards: async () => {
      const read = await capability.act('kernel.questions', { state: 'open' });

      invariant(read.kind === 'done', 'questions read');

      return read.value.map((question) => question.reason.kind);
    },
    readHolds: async () => {
      const read = await capability.act('kernel.status', {});

      invariant(read.kind === 'done', 'holds read');

      return read.value.holds.map((hold) => hold.reason);
    },
  };
}
