import { expect, test } from 'bun:test';
import type { NewEvent } from '@heynixie/kernel';
import { createProjectionStore } from '@heynixie/kernel/test-utils';
import { buildOwner } from '@heynixie/storage';
import { LAYOUT_KINDS, LAYOUT_TYPE, SCREEN_KINDS, SCREEN_TYPE } from '../constants.ts';
import { SCREENS_MIGRATIONS } from '../schema/screens-migrations.ts';
import type { ScreensTables } from '../types.ts';
import { screensProjection } from './screens-projection.ts';

async function setupTest() {
  const projection = await createProjectionStore({
    owner: buildOwner<ScreensTables>('screens', SCREENS_MIGRATIONS),
    projection: screensProjection,
    readRows: async (db) => [
      {
        screens: await db.selectFrom('screens_screens').selectAll().execute(),
        regions: await db.selectFrom('screens_regions').selectAll().orderBy('region_id').execute(),
        layouts: await db.selectFrom('screens_layouts').selectAll().execute(),
      },
    ],
  });

  const appendTo =
    (type: string, id: string) =>
    (kind: string, clear: NonNullable<NewEvent['clear']>, atMs: number) =>
      projection.append({ kind, subject: { type, id }, clear }, atMs);

  return {
    ...projection,
    appendScreen: appendTo(SCREEN_TYPE, 'hall'),
    appendLayout: appendTo(LAYOUT_TYPE, 'evening'),
  };
}

test('it builds the same screen, regions and saved layouts live and after a rebuild', async () => {
  const ctx = await setupTest();

  await ctx.appendScreen(SCREEN_KINDS.connected, { sessionID: 'ses-1', isWall: true }, 1000);
  await ctx.appendScreen(SCREEN_KINDS.switched, { isOn: true }, 2000);

  await ctx.appendScreen(
    SCREEN_KINDS.layoutSet,
    {
      regions: [
        { regionID: 'left', isKept: false },
        { regionID: 'right', isKept: false },
      ],
    },
    3000,
  );

  const place = { instanceID: 'jetty', revision: 1, atEnd: 'previous', actionID: 'act-1' };

  await ctx.appendScreen(
    SCREEN_KINDS.placed,
    { ...place, regionID: 'left', shownID: 'shown-1', endsAtMs: null },
    4000,
  );

  await ctx.appendScreen(
    SCREEN_KINDS.placed,
    { ...place, regionID: 'left', shownID: 'shown-2', endsAtMs: 9000 },
    5000,
  );

  await ctx.appendLayout(
    LAYOUT_KINDS.saved,
    {
      screenID: 'hall',
      regions: [{ regionID: 'left', instanceID: 'jetty', endsAtMs: null, covered: [] }],
    },
    6000,
  );

  await ctx.appendScreen(
    SCREEN_KINDS.tapped,
    { regionID: 'left', shownID: 'shown-2', instanceID: 'jetty', revision: 1, hasWoken: true },
    7000,
  );

  await ctx.appendScreen(SCREEN_KINDS.disconnected, {}, 8000);

  const rows = await ctx.readLiveAndRebuilt();

  const built = {
    screens: [
      expect.objectContaining({
        screen_id: 'hall',
        is_on: 1,
        is_online: 0,
        online_changed_at_ms: 8000,
      }),
    ],
    regions: [
      expect.objectContaining({ region_id: 'left' }),
      { screen_id: 'hall', region_id: 'right', contents: '[]' },
    ],
    layouts: [expect.objectContaining({ layout_id: 'evening', saved_at_ms: 6000 })],
  };

  expect(rows).toStrictEqual({ live: [built], rebuilt: [built] });
  expect(rows.rebuilt).toStrictEqual(rows.live);
});

test('it starts a waiting placement on the first connection and keeps its end on rebuild', async () => {
  const ctx = await setupTest();

  const connection = { sessionID: 'ses-1', isWall: false };

  await ctx.appendScreen(SCREEN_KINDS.connected, connection, 1000);

  await ctx.appendScreen(
    SCREEN_KINDS.layoutSet,
    { regions: [{ regionID: 'left', isKept: false }] },
    2000,
  );

  await ctx.appendScreen(SCREEN_KINDS.disconnected, {}, 3000);

  const placement = await ctx.appendScreen(
    SCREEN_KINDS.placed,
    {
      regionID: 'left',
      shownID: 'shown-1',
      instanceID: 'jetty',
      revision: 1,
      endsAtMs: null,
      waitsMs: 60_000,
      atEnd: 'blank',
      actionID: 'act-1',
    },
    4000,
  );

  await ctx.appendScreen(SCREEN_KINDS.connected, connection, 70_000);
  await ctx.appendScreen(SCREEN_KINDS.connected, connection, 80_000);

  const rows = await ctx.readLiveAndRebuilt();

  const region = {
    screen_id: 'hall',
    region_id: 'left',
    contents: JSON.stringify([
      {
        shownID: 'shown-1',
        instanceID: 'jetty',
        endsAtMs: 130_000,
        actionID: 'act-1',
        seq: placement.seq,
      },
    ]),
  };

  const built = [expect.objectContaining({ regions: [region] })];

  expect(rows).toStrictEqual({ live: built, rebuilt: built });
});

test('it keeps the switch and the end of a forgotten show, live and after a rebuild', async () => {
  const ctx = await setupTest();

  await ctx.appendScreen(SCREEN_KINDS.connected, { sessionID: 'ses-1', isWall: true }, 1000);

  const shown = await ctx.appendScreen(
    SCREEN_KINDS.shown,
    { lastsMs: 60_000, isWaiting: false },
    2000,
  );

  await ctx.appendScreen(SCREEN_KINDS.switched, { isOn: true }, 3000);
  await ctx.erase({ eventID: shown.eventID });

  const rows = await ctx.readLiveAndRebuilt();

  const built = {
    screens: [
      expect.objectContaining({
        is_on: 1,
        show_event_id: shown.eventID,
        show_ends_at_ms: 62_000,
      }),
    ],
    regions: [],
    layouts: [],
  };

  expect(rows).toStrictEqual({ live: [built], rebuilt: [built] });
});
