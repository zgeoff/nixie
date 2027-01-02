import { expect, test } from 'bun:test';
import { sql } from 'kysely';
import { KERNEL_OWNER } from '../schema/kernel-owner.ts';
import { createProjectionStore } from '../test-utils/create-projection-store.ts';
import { ACTIONS_PROJECTION } from './actions-projection.ts';

interface SettledClear {
  readonly state: string;
  readonly reach?: readonly string[];
  readonly freesKey?: true;
}

async function setupTest() {
  const projection = await createProjectionStore({
    owner: KERNEL_OWNER,
    projection: ACTIONS_PROJECTION,
    readRows: (db) =>
      db
        .selectFrom('kernel_actions')
        .select(['action_id', 'once_key', 'routine', 'holds_result'])
        .select((eb) => [
          eb('reach_event_id', 'is not', null).as('has_reach'),
          sql`(select group_concat(position || ' ' || phase, ', ' order by position)
            from kernel_rulings where kernel_rulings.action_id = kernel_actions.action_id)`.as(
            'rulings',
          ),
        ])
        .orderBy('action_id')
        .execute(),
  });

  return {
    ...projection,
    start: (id: string, once = 'press-1') =>
      projection.append(
        {
          kind: 'kernel.action-started',
          subject: { type: 'kernel.action', id },
          clear: {
            operation: 'garden.unlock',
            actorID: 'owner',
            work: null,
            cause: [],
            inputDigest: 'digest-1',
            askedAtMs: 1000,
            once,
          },
        },
        1000,
      ),
    rule: (id: string, position: number, phase: 'before-prepare' | 'commit') =>
      projection.append(
        {
          kind: 'kernel.action-ruled',
          subject: { type: 'kernel.action', id },
          clear: { position, check: 'new', phase, ruling: 'allow' },
        },
        1500,
      ),
    settle: (id: string, clear: SettledClear) =>
      projection.append(
        {
          kind: 'kernel.action-settled',
          subject: { type: 'kernel.action', id },
          clear: { reads: [], ...clear },
        },
        2000,
      ),
  };
}

test('it indexes only explicit sources on a refusal and keeps its reads separate', async () => {
  const projection = await createProjectionStore({
    owner: KERNEL_OWNER,
    projection: ACTIONS_PROJECTION,
    readRows: async (db) => {
      const reads = await db.selectFrom('kernel_action_reads').select('subject_id').execute();
      const sources = await db.selectFrom('kernel_action_sources').select('subject_id').execute();

      return [{ reads, sources }];
    },
  });

  const subject = { type: 'kernel.action', id: 'review' };

  await projection.append(
    {
      kind: 'kernel.action-started',
      subject,
      clear: {
        operation: 'garden.review',
        actorID: 'owner',
        work: null,
        cause: [],
        inputDigest: 'digest-2',
        askedAtMs: 1000,
      },
    },
    1000,
  );

  await projection.append(
    {
      kind: 'kernel.action-settled',
      subject,
      clear: {
        state: 'refused',
        reads: [
          { type: 'garden.bed', id: 'north' },
          { type: 'garden.bed', id: 'south' },
        ],
        sources: [{ type: 'garden.bed', id: 'north' }],
      },
    },
    2000,
  );

  const read = await projection.readLiveAndRebuilt();

  const rows = [
    {
      reads: [{ subject_id: 'north' }, { subject_id: 'south' }],
      sources: [{ subject_id: 'north' }],
    },
  ];

  expect(read).toStrictEqual({ live: rows, rebuilt: rows });
});

test('it indexes nothing that an older routine read listed, live and after a rebuild', async () => {
  const projection = await createProjectionStore({
    owner: KERNEL_OWNER,
    projection: ACTIONS_PROJECTION,
    readRows: async (db) => [
      {
        reads: await db.selectFrom('kernel_action_reads').selectAll().execute(),
        sources: await db.selectFrom('kernel_action_sources').selectAll().execute(),
        actions: await db.selectFrom('kernel_actions').select(['state', 'routine']).execute(),
      },
    ],
  });

  const subject = { type: 'kernel.action', id: 'look' };

  await projection.append(
    {
      kind: 'kernel.action-started',
      subject,
      clear: {
        operation: 'garden.list',
        actorID: 'owner',
        work: null,
        cause: [],
        inputDigest: 'digest-3',
        askedAtMs: 1000,
        routine: true,
      },
    },
    1000,
  );

  await projection.append(
    {
      kind: 'kernel.action-settled',
      subject,
      clear: {
        state: 'done',
        reads: [{ type: 'garden.bed', id: 'north' }],
        sources: [{ type: 'garden.bed', id: 'south' }],
        routine: true,
      },
    },
    2000,
  );

  const read = await projection.readLiveAndRebuilt();

  const rows = [
    { reads: [], sources: [], actions: [{ state: 'done' as const, routine: 1 as const }] },
  ];

  expect(read).toStrictEqual({ live: rows, rebuilt: rows });
});

test('it holds the same keys after a rebuild, and none for an action refused for a tap', async () => {
  const ctx = await setupTest();

  await ctx.start('action-1');
  await ctx.settle('action-1', { state: 'denied', freesKey: true });
  await ctx.start('action-2');
  await ctx.settle('action-2', { state: 'done' });

  const rows = [
    {
      action_id: 'action-1',
      once_key: null,
      routine: 1,
      holds_result: 1,
      has_reach: 0,
      rulings: null,
    },
    {
      action_id: 'action-2',
      once_key: 'press-1',
      routine: 0,
      holds_result: 1,
      has_reach: 0,
      rulings: null,
    },
  ] as const;

  const read = await ctx.readLiveAndRebuilt();

  expect(read).toStrictEqual({
    live: [...rows],
    rebuilt: [...rows],
  });
});

test('it keeps the key of a deny that no better evidence lifts', async () => {
  const ctx = await setupTest();

  await ctx.start('action-1');
  await ctx.settle('action-1', { state: 'denied' });

  const rows = [
    {
      action_id: 'action-1',
      once_key: 'press-1',
      routine: 0,
      holds_result: 1,
      has_reach: 0,
      rulings: null,
    },
  ] as const;

  const read = await ctx.readLiveAndRebuilt();

  expect(read).toStrictEqual({
    live: [...rows],
    rebuilt: [...rows],
  });
});

test('it holds the same reach after a rebuild', async () => {
  const ctx = await setupTest();

  await ctx.start('action-1');

  await ctx.settle('action-1', {
    state: 'asked',
    reach: ['garden.unlock'],
  });

  const rows = [
    {
      action_id: 'action-1',
      once_key: 'press-1',
      routine: 0,
      holds_result: 1,
      has_reach: 1,
      rulings: null,
    },
  ] as const;

  const read = await ctx.readLiveAndRebuilt();

  expect(read).toStrictEqual({ live: [...rows], rebuilt: [...rows] });
});

test('it holds each ruling that came after the action started, and none for an action that got none', async () => {
  const ctx = await setupTest();

  await ctx.start('action-1');
  await ctx.start('action-2', 'press-2');
  await ctx.settle('action-2', { state: 'failed' });
  await ctx.rule('action-1', 0, 'before-prepare');
  await ctx.rule('action-1', 1, 'commit');
  await ctx.settle('action-1', { state: 'done' });

  const read = await ctx.readLiveAndRebuilt();

  const common = { routine: 0, holds_result: 1, has_reach: 0 } as const;

  const rows = [
    {
      ...common,
      action_id: 'action-1',
      once_key: 'press-1',
      rulings: '0 before-prepare, 1 commit',
    },
    { ...common, action_id: 'action-2', once_key: 'press-2', rulings: null },
  ];

  expect(read).toStrictEqual({ live: rows, rebuilt: rows });
});
