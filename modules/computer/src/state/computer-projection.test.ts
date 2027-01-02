import { expect, test } from 'bun:test';
import { createProjectionStore } from '@heynixie/kernel/test-utils';
import { buildOwner } from '@heynixie/storage';
import { COMPUTER_MIGRATIONS } from '../schema/computer-migrations.ts';
import type { ComputerTables } from '../types.ts';
import { computerProjection } from './computer-projection.ts';

async function setupTest() {
  const store = await createProjectionStore({
    owner: buildOwner<ComputerTables>('computer', COMPUTER_MIGRATIONS),
    projection: computerProjection,
    readRows: async (db) => [
      {
        views: await db
          .selectFrom('computer_views')
          .select(['view_id', 'tab', 'action_id'])
          .execute(),
        openings: await db.selectFrom('computer_openings').select('action_id').execute(),
        sites: await db.selectFrom('computer_sites_to_clear').select('clearing_id').execute(),
        control: await db.selectFrom('computer_control').selectAll().execute(),
      },
    ],
  });

  const desktop = { type: 'computer.desktop', id: 'desk' };

  return {
    ...store,
    addOpening: (action: string) =>
      store.append({ kind: 'computer.opened', subject: desktop, clear: { action } }, 1000),
    addView: (id: string, tab: string) =>
      store.append(
        {
          kind: 'computer.viewed',
          subject: { type: 'computer.view', id },
          clear: {
            action: 'look',
            kind: 'page',
            guest: 'guest',
            tab,
            page: 1,
            text: null,
            picture: null,
          },
        },
        2000,
      ),
    addHold: () =>
      store.append(
        {
          kind: 'computer.taken-over',
          subject: desktop,
          clear: { connection: 'page', thread: 'tide' },
        },
        3000,
      ),
    addHandBack: () =>
      store.append(
        { kind: 'computer.handed-back', subject: desktop, clear: { how: 'handed-back' } },
        4000,
      ),
    addAsk: () =>
      store.append(
        { kind: 'computer.asked', subject: desktop, clear: { thread: 'tide', lapsesAtMs: 9000 } },
        5000,
      ),
    addAskEnd: () =>
      store.append(
        { kind: 'computer.ask-ended', subject: desktop, clear: { how: 'withdrawn' } },
        6000,
      ),
    addSite: (id: string) =>
      store.append(
        { kind: 'computer.site-noted', subject: { type: 'computer.clearing', id } },
        7000,
      ),
  };
}

test('it builds the same rows live and after a rebuild', async () => {
  const ctx = await setupTest();

  await ctx.addOpening('first');
  await ctx.addView('page', 't3');

  const hold = await ctx.addHold();
  const ask = await ctx.addAsk();

  await ctx.addSite('site');

  const read = await ctx.readLiveAndRebuilt();

  expect(read.rebuilt).toStrictEqual(read.live);

  expect(read.live).toStrictEqual([
    {
      views: [{ view_id: 'page', tab: 't3', action_id: 'look' }],
      openings: [{ action_id: 'first' }],
      sites: [{ clearing_id: 'site' }],
      control: [
        {
          desktop_id: 'desk',
          files_changed_seq: hold.seq,
          held_by: 'page',
          held_since_ms: 3000,
          held_thread: 'tide',
          held_seq: hold.seq,
          handed_back_event_id: null,
          ask_event_id: ask.eventID,
          ask_thread: 'tide',
          asked_at_ms: 5000,
          ask_lapses_at_ms: 9000,
          ask_seq: ask.seq,
        },
      ],
    },
  ]);
});

test('it keeps when a take-over began as another page goes on with it', async () => {
  const ctx = await setupTest();

  await ctx.addOpening('first');
  await ctx.addHold();

  const next = await ctx.append(
    {
      kind: 'computer.taken-over',
      subject: { type: 'computer.desktop', id: 'desk' },
      clear: { connection: 'next page', thread: 'tide' },
    },
    3500,
  );

  const read = await ctx.readLiveAndRebuilt();

  expect(read.rebuilt).toStrictEqual(read.live);

  expect(read.live).toMatchObject([
    { control: [{ held_by: 'next page', held_since_ms: 3000, held_seq: next.seq }] },
  ]);
});

test('it forgets an ask and a hand-back, and keeps what they changed', async () => {
  const ctx = await setupTest();

  await ctx.addOpening('first');
  await ctx.addHold();

  const back = await ctx.addHandBack();
  const ask = await ctx.addAsk();

  await ctx.erase({ eventID: back.eventID });
  await ctx.erase({ eventID: ask.eventID });

  const read = await ctx.readLiveAndRebuilt();

  expect(read.rebuilt).toStrictEqual(read.live);

  expect(read.live).toMatchObject([
    { control: [{ held_by: null, handed_back_event_id: null, ask_event_id: null }] },
  ]);
});

test('it lets a later ask stand when an earlier one is forgotten', async () => {
  const ctx = await setupTest();

  await ctx.addOpening('first');

  const first = await ctx.addAsk();

  await ctx.addAskEnd();

  const second = await ctx.addAsk();

  await ctx.erase({ eventID: first.eventID });

  const read = await ctx.readLiveAndRebuilt();

  expect(read.rebuilt).toStrictEqual(read.live);
  expect(read.live).toMatchObject([{ control: [{ ask_event_id: second.eventID }] }]);
});
