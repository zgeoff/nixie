import { existsSync } from 'node:fs';
import { EVENTS_OWNER, openLocalKeyRing } from '@heynixie/events';
import { defineFeature, done } from '@heynixie/kernel';
import type { AttemptContext, Clock, ProbeResult, RetryRule } from '@heynixie/kernel';
import { capabilityAllExcept, startInstalledHost } from '@heynixie/kernel/test-utils';
import type { Migration, Store } from '@heynixie/storage';
import { COPY_FILES, openSqliteStore, writeStoreCopy } from '@heynixie/store-sqlite';
import { throwHookFailure } from '@heynixie/store-sqlite/test-utils';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { removeUpgradeKeys } from '../remove-upgrade-keys.ts';
import { writeUpgradeCopy } from '../write-upgrade-copy.ts';

export interface BarnPlan {
  readonly path: string;
  readonly atMs: number;
  readonly retry: RetryRule;

  // What the service answers each letter, given the key it was posted under.
  readonly post: (key: string) => Promise<string>;
  readonly probe?: (key: string) => ProbeResult<string>;

  // Wraps the store, so a test can cut a start short.
  readonly wrap?: (store: Store) => Store;

  // How many migrations the barn declares, each adding a shed table, so a later start with more
  // upgrades the store. Left out, none.
  readonly sheds?: number;

  // The version of the barn's one projection, and whether it can still read a kept note. Left out,
  // version 1, which can.
  readonly notes?: { readonly version: number; readonly isReadable: boolean };

  // Copies the store beside it before an upgrade, as nixie start does.
  readonly isUpgradeCopied?: boolean;
}

// One key for every start, so each opens the same log.
const ROOT_KEY = Uint8Array.from({ length: 32 }, (_, index) => index + 9);

// The kernel on a SQLite file, with one feature that posts letters and keeps notes it can forget.
// Time stands still at the plan's time, so a test sets the time of each start.
export async function startBarnHost(plan: BarnPlan) {
  const isNew = !existsSync(plan.path);

  const opened = await openSqliteStore(plan.path, {
    log: throwHookFailure,
  });

  invariant(opened.kind === 'opened', `the store did not open: ${opened.kind}`);

  const store = plan.wrap?.(opened.store) ?? opened.store;
  const clock = buildStillClock(plan.atMs);

  const ids = {
    uuid: () => crypto.randomUUID(),
    bytes: (count: number) => crypto.getRandomValues(new Uint8Array(count)),
  };

  const barn = buildBarnFeature(plan);

  const started = await startInstalledHost(store, {
    isNew,
    keyRing: openLocalKeyRing(ROOT_KEY),
    clock,
    ids,
    ...(plan.isUpgradeCopied === true
      ? {
          beforeUpgrade: () =>
            writeUpgradeCopy(store, {
              dataPath: plan.path,
              clock,
              ids,
              writeCopy: writeStoreCopy,
              apartFile: COPY_FILES.apart,
            }),
          endUpgrade: () => {
            removeUpgradeKeys(plan.path, COPY_FILES.apart);

            return Promise.resolve();
          },
        }
      : {}),
    roles: { owner: 'Owner' },
    features: [barn],
  });

  invariant(started.kind === 'started', `the host did not start: ${JSON.stringify(started)}`);

  const host = started.host;
  const owner = host.actors.get('owner');

  invariant(owner !== undefined, 'the installation keeps its owner');

  const capability = capabilityAllExcept(host, { features: [barn] }, owner, []);

  return {
    store: opened.store,
    capability,
    stop: () => host.stop({ graceMs: 0 }),
    readWrappedKeys: () =>
      opened.store.withReadTransaction(async (tx) => {
        const rows = await EVENTS_OWNER.toTables(tx)
          .selectFrom('events_keys')
          .select('wrapped')
          .execute();

        return rows.map((row) => row.wrapped);
      }),
    readLastForgetSeq: () =>
      opened.store.withReadTransaction(async (tx) => {
        const row = await EVENTS_OWNER.toTables(tx)
          .selectFrom('events_last_forget')
          .select('seq')
          .executeTakeFirst();

        return row?.seq ?? 0;
      }),
    readHeadSeq: () =>
      opened.store.withReadTransaction(async (tx) => {
        const row = await EVENTS_OWNER.toTables(tx)
          .selectFrom('events_log')
          .select((eb) => eb.fn.max('seq').as('headSeq'))
          .executeTakeFirst();

        return row?.headSeq ?? 0;
      }),
    readSends: async () => {
      const page = await capability.act('kernel.activity', {});

      invariant(page.kind === 'done', `the activity read ended ${page.kind}`);

      return page.value.records.flatMap((record) => record.sends.map((send) => send.outcome));
    },
    readQuestions: async (state: 'open' | 'expired' | 'withdrawn' = 'open') => {
      const listed = await capability.act('kernel.questions', { state });

      invariant(listed.kind === 'done', `the question list ended ${listed.kind}`);

      return listed.value.map((question) => question.reason.kind);
    },
    readHolds: async () => {
      const status = await capability.act('kernel.status', {});

      invariant(status.kind === 'done', `the status read ended ${status.kind}`);

      return status.value.holds.map((hold) => hold.reason).toSorted();
    },

    // The reason of each hold, as a feature reads it in its own transaction.
    readFeatureHolds: async () => {
      const read = await capability.act('barn.holds', {});

      invariant(read.kind === 'done', `the feature's hold read ended ${read.kind}`);

      return read.value.toSorted();
    },
  };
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

const LETTER = z.object({ letter: z.string() });
const NOTE = z.object({ note: z.string() });

function buildBarnFeature(plan: BarnPlan) {
  const kit = defineFeature<object>()({
    name: 'barn',
    subjects: { note: { shortIDPrefix: 'nte' } },
    migrations: Array.from({ length: plan.sheds ?? 0 }, (_, index): Migration => ({
      name: `create-shed-${String(index)}`,
      up: (db) =>
        db.schema
          .createTable(`barn_shed_${String(index)}`)
          .addColumn('id', 'text')
          .execute(),
    })),
  });

  const inside = { changesData: true, undoable: true, destinations: [], widensAccess: false };
  const probe = plan.probe;

  const notes = kit.projection({
    name: 'notes',
    version: plan.notes?.version ?? 1,
    kinds: ['barn.noted'],
    reset: async () => {},
    apply: () =>
      plan.notes?.isReadable === false
        ? Promise.reject(new Error('barn.noted has no usable words'))
        : Promise.resolve(),
    forget: async () => {},
  });

  const post = kit.operation({
    description: 'Posts a letter.',
    input: LETTER,
    output: z.string(),
    impact: () => ({ ...inside, destinations: [{ kind: 'host', id: 'post.test' }] }),
    describe: (input) => ({ sentence: `Post ${input.letter}.`, fields: [] }),
    apply: (tx, input) => tx.send({ letter: input.letter }),
    send: {
      intent: LETTER,
      retry: plan.retry,
      attempt: (_intent, context) => plan.post(context.key),
      ...(probe === undefined
        ? {}
        : {
            probe: (_intent: unknown, context: Pick<AttemptContext, 'key'>) =>
              Promise.resolve(probe(context.key)),
          }),
      record: (_tx, _intent, outcome) => {
        const posted = outcome.kind === 'done' ? done(outcome.sent ?? 'posted') : undefined;

        return Promise.resolve(posted);
      },
    },
  });

  const note = kit.operation({
    description: 'Keeps a note.',
    input: NOTE,
    output: z.string(),
    impact: () => inside,
    describe: () => ({ sentence: 'Keep a note.', fields: [] }),
    apply: async (tx, input) => {
      const subject = tx.newSubject('barn.note');

      await tx.append({ kind: 'barn.noted', subject, payload: { note: input.note } });

      return done(subject.id);
    },
  });

  const read = kit.operation({
    description: 'Says whether a note was forgotten.',
    input: NOTE,
    output: z.boolean(),
    impact: () => ({ ...inside, changesData: false }),
    describe: () => ({ sentence: 'Read a note.', fields: [] }),
    apply: async (tx, input) => {
      const isErased = await tx.readIsErased({ type: 'barn.note', id: input.note });

      return done(isErased);
    },
  });

  const holds = kit.operation({
    description: 'Lists why the store is held.',
    input: z.object({}),
    output: z.array(z.string()),
    impact: () => ({ ...inside, changesData: false }),
    describe: () => ({ sentence: 'Read the holds.', fields: [] }),
    apply: async (tx) => {
      const held = await tx.readHolds();

      return done(held.map((hold) => hold.reason.kind));
    },
  });

  return kit.feature({
    projections: [notes],
    operations: { 'barn.post': post, 'barn.note': note, 'barn.read': read, 'barn.holds': holds },
  });
}
