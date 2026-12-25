import { expect, onTestFinished, test } from 'bun:test';
import { buildOwnedProjections, openEventLog, openLocalKeyRing } from '@heynixie/events';
import { seedStaleProjections } from '@heynixie/events/test-utils';
import { createTestStore } from '@heynixie/storage/test-utils';
import { toTagged } from '@zgeoff/std';
import { sql } from 'kysely';
import invariant from 'tiny-invariant';
import { ACTIONS_PROJECTION } from '../act/actions-projection.ts';
import type { JsonObject, Store } from '../core-tier/types.ts';
import { createInstallation } from '../installation/create-installation.ts';
import { createTestIDs } from '../test-utils/create-test-ids.ts';
import { manualClock } from '../test-utils/manual-clock.ts';
import { buildTestPlan, startInstalledHost } from '../test-utils/start-installed-host.ts';
import type { ActionID } from '../types.ts';
import { KERNEL_MIGRATIONS } from './kernel-migrations.ts';
import { KERNEL_OWNER } from './kernel-owner.ts';

interface OldEvent {
  readonly kind: string;
  readonly clear: JsonObject;
  readonly payload: JsonObject;
}

async function setupTest() {
  const opened = await createTestStore([]);

  // createInstallation closes the store, and the test goes on with it.
  const store: Store = { ...opened, close: () => Promise.resolve() };
  const ids = createTestIDs();
  const actionID = toTagged<ActionID>('action-1');

  const platform = {
    clock: manualClock(10_000),
    ids,
    keyRing: openLocalKeyRing(new Uint8Array(32).fill(1)),
    roles: { owner: 'Owner' },
  };

  // An installation as the release before the migration left it, with the old events of one action in
  // its log, and the rows that release built from them.
  const createOlderInstallation = async (events: readonly OldEvent[]) => {
    const added = KERNEL_MIGRATIONS.findIndex(
      (migration) => migration.name === 'drop-private-words',
    );

    const older: Store = {
      ...store,
      runMigrations: (owners, atMs) =>
        store.runMigrations(
          owners.map((owner) =>
            owner.name === 'kernel'
              ? { ...owner, migrations: owner.migrations.slice(0, added) }
              : owner,
          ),
          atMs,
        ),
    };

    const created = await createInstallation(older, {
      ...platform,
      importedActors: [{ role: 'owner', id: 'owner', label: 'Owner' }],
      build: () => ({ plan: buildTestPlan({ features: [] }), imports: [] }),
    });

    invariant(created.kind === 'created', JSON.stringify(created));

    // The log takes only a kind that a projection lists, and today none lists the opening of words.
    const log = openEventLog({
      keyRing: platform.keyRing,
      ids,
      projections: [buildOwnedProjections(KERNEL_OWNER, [{ ...ACTIONS_PROJECTION, version: 16 }])],
      inMemory: [
        {
          name: 'openings',
          kinds: ['kernel.private-opened'],
          apply: () => {},
          forget: () => {},
          clear: () => {},
        },
      ],
    });

    await seedStaleProjections(store);

    await store.withWriteTransaction(async (tx) => {
      await log.syncProjections(tx);

      for (const event of events) {
        await log.append(tx, {
          ...event,
          subject: { type: 'kernel.action', id: actionID },
          eventID: ids.uuid(),
          atMs: 1000,
          actorID: 'owner',
        });
      }

      const db = KERNEL_OWNER.toTables(tx);

      await sql`UPDATE kernel_actions
        SET is_summary_private = 1, has_private_line = 1, private_opened_at_ms = 2000`.execute(db);

      await sql`INSERT INTO kernel_private_subjects (action_id, subject_type, subject_id)
        VALUES (${actionID}, 'garden.bed', 'bed-1')`.execute(db);
    });
  };

  // The columns and tables whose names speak of private words.
  const readPrivateSchema = () =>
    store.withReadTransaction(async (tx) => {
      const found = await sql`
        SELECT name FROM pragma_table_info('kernel_actions') WHERE name LIKE '%private%'
        UNION SELECT name FROM sqlite_master WHERE name LIKE 'kernel_private%'`.execute(
        KERNEL_OWNER.toTables(tx),
      );

      return found.rows;
    });

  return {
    actionID,
    createOlderInstallation,
    readPrivateSchema,

    // Starts today's host on the store, which migrates it and builds its projections again.
    start: async () => {
      const started = await startInstalledHost(store, { ...platform, features: [] });

      invariant(started.kind === 'started', JSON.stringify(started));
      onTestFinished(() => started.host.stop({ graceMs: 0 }));

      return started.host.capability({ id: 'owner', label: 'Owner' }, [
        'kernel.activity',
        'kernel.result',
      ]);
    },
  };
}

test('it starts on a store whose actions had private words, and shows them', async () => {
  const ctx = await setupTest();

  await ctx.createOlderInstallation([
    {
      kind: 'kernel.action-started',
      clear: {
        operation: 'garden.note',
        actorID: 'owner',
        cause: [],
        inputDigest: 'digest-1',
        askedAtMs: 1000,
      },
      payload: {
        input: { text: 'peas', bed: 'north' },
        actor: { id: 'owner', label: 'Owner' },
      },
    },
    {
      kind: 'kernel.action-edited',
      clear: {
        inputDigest: 'digest-2',
        hasPrivateLine: true,
        touched: [{ type: 'garden.bed', id: 'bed-1' }],
      },
      payload: {
        input: { text: 'beans', bed: 'north' },
        edits: [{ path: ['text'], label: 'Text', value: 'beans', isPrivate: true }],
      },
    },
    {
      kind: 'kernel.action-described',
      clear: {
        isPrivate: true,
        hasPrivateLine: true,
        touched: [{ type: 'garden.bed', id: 'bed-1' }],
        changesData: true,
      },
      payload: {
        sentence: 'Write a note',
        fields: [{ label: 'Bed', value: 'north', isPrivate: true }],
      },
    },
    {
      kind: 'kernel.action-settled',
      clear: { state: 'done', reads: [] },
      payload: { result: { kind: 'done', actionID: ctx.actionID, value: null } },
    },
    { kind: 'kernel.private-opened', clear: {}, payload: {} },
  ]);

  const before = await ctx.readPrivateSchema();
  const you = await ctx.start();
  const activity = await you.act('kernel.activity', {});
  const result = await you.act('kernel.result', { actionID: ctx.actionID });
  const after = await ctx.readPrivateSchema();

  expect({ before, activity, result, after }).toMatchObject({
    before: [
      { name: 'has_private_line' },
      { name: 'is_summary_private' },
      { name: 'kernel_private_subjects' },
      { name: 'private_opened_at_ms' },
    ],
    activity: {
      value: {
        records: [
          {
            id: 'action-1',
            result: 'done',
            summary: { sentence: 'Write a note', fields: [{ label: 'Bed', value: 'north' }] },
          },
        ],
      },
    },
    result: {
      value: {
        result: { kind: 'done', edits: [{ path: ['text'], label: 'Text', value: 'beans' }] },
        input: { kind: 'present', value: { text: 'beans', bed: 'north' } },
      },
    },
    after: [],
  });
});

test('it lists an action with no summary when its old description kept only the label of a line', async () => {
  const ctx = await setupTest();

  await ctx.createOlderInstallation([
    {
      kind: 'kernel.action-started',
      clear: {
        operation: 'garden.note',
        actorID: 'owner',
        cause: [],
        inputDigest: 'digest-1',
        askedAtMs: 1000,
      },
      payload: { input: { text: 'peas' }, actor: { id: 'owner', label: 'Owner' } },
    },
    {
      kind: 'kernel.action-described',
      clear: { isPrivate: false, hasPrivateLine: true, changesData: true },
      payload: { sentence: 'Write a note', fields: [{ label: 'Text', isPrivate: true }] },
    },
    {
      kind: 'kernel.action-settled',
      clear: { state: 'done', reads: [] },
      payload: { result: { kind: 'done', actionID: ctx.actionID, value: null } },
    },
  ]);

  const you = await ctx.start();
  const activity = await you.act('kernel.activity', {});

  expect(activity).toMatchObject({
    value: { records: [{ id: 'action-1', result: 'done', summary: null }] },
  });
});
