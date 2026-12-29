import { expect, test } from 'bun:test';
import { listPageNames } from '../test-utils/list-page-names.ts';
import { startScreensHost } from '../test-utils/start-screens-host.ts';

async function setupTest() {
  const host = await startScreensHost();
  const tab = await host.openTab('ses-desk');

  const screenID = tab.screenID;

  await host.conversation.run('screens.set-layout', {
    screenID,
    columns: ['2fr', '1fr'],
    rows: ['1fr'],
    regions: [
      { region: 'main', column: 1, row: 1 },
      { region: 'side', column: 2, row: 1 },
    ],
  });

  // Waits until the regions show instances of these names, and gives the names.
  const waitForShown = async (...names: readonly (string | null)[]) => {
    const scene = await tab.waitForScene((one) => Bun.deepEquals(listPageNames(one), names));

    return listPageNames(scene);
  };

  const place = (input: Record<string, unknown>) =>
    host.conversation.act('screens.place', { screenID, region: 'main', ...input });

  return { ...host, tab, screenID, waitForShown, place };
}

test('it brings back each thing that a timed one covered, one after the other, over a restart', async () => {
  const ctx = await setupTest();
  const first = await ctx.addWidget({ name: 'First' });
  const second = await ctx.addWidget({ name: 'Second' });
  const third = await ctx.addWidget({ name: 'Third' });

  await ctx.place({ instanceID: first.instanceID });
  await ctx.place({ instanceID: second.instanceID, minutes: 10, atEnd: 'previous' });
  await ctx.place({ instanceID: third.instanceID, minutes: 5, atEnd: 'previous' });
  await ctx.waitForShown('Third one', null);

  ctx.advance(5 * 60_000);

  await ctx.waitForShown('Second one', null);
  await ctx.restart();

  ctx.advance(5 * 60_000);

  const tab = await ctx.openTab('ses-desk');
  const scene = await tab.waitForScene();

  expect(scene.layout?.regions[0]?.page?.name).toBe('First one');
});

test('it blanks a region once its minutes are over, and leaves the others', async () => {
  const ctx = await setupTest();
  const tides = await ctx.addWidget({ name: 'Tides' });
  const moon = await ctx.addWidget({ name: 'Moon' });

  await ctx.place({ instanceID: tides.instanceID, minutes: 5 });
  await ctx.place({ region: 'side', instanceID: moon.instanceID });
  await ctx.waitForShown('Tides one', 'Moon one');

  ctx.advance(5 * 60_000);

  const result = await ctx.waitForShown(null, 'Moon one');

  expect(result).toStrictEqual([null, 'Moon one']);
});

test('it names the regions there are when it refuses another one', async () => {
  const ctx = await setupTest();
  const tides = await ctx.addWidget();
  const result = await ctx.place({ region: 'top', instanceID: tides.instanceID });

  expect(result).toMatchObject({
    kind: 'refused',
    refusal: { kind: 'no-region', regions: ['main', 'side'] },
  });
});

test('it shows a placement after an offline screen reconnects', async () => {
  const ctx = await setupTest();
  const tides = await ctx.addWidget();

  ctx.tab.close();
  ctx.advance(61_000);

  const result = await ctx.place({ instanceID: tides.instanceID });
  const back = await ctx.openTab('ses-desk');
  const scene = await back.waitForScene((one) => (one.layout?.regions[0]?.page ?? null) !== null);

  expect([result, listPageNames(scene)]).toMatchObject([
    { kind: 'done', value: null },
    ['Tides one', null],
  ]);
});

test.each([
  ['after a long absence', 61_000, 10 * 60_000],
  ['before the offline notice', 0, 15_000],
  ['after the full duration passes offline', 0, 10 * 60_000],
])(
  'it starts a timed placement when the screen reconnects %s',
  async (_name, awayMs, untilBackMs) => {
    const ctx = await setupTest();
    const tide = await ctx.addWidget();

    ctx.tab.close();
    ctx.advance(awayMs);

    await ctx.place({ instanceID: tide.instanceID, minutes: 2 });

    ctx.advance(untilBackMs);

    const back = await ctx.openTab('ses-desk');

    const during = await back.waitForScene(
      (one) => (one.layout?.regions[0]?.page ?? null) !== null,
    );

    ctx.advance(2 * 60_000 - 1);

    const beforeEnd = await back.waitForScene();

    ctx.advance(1);

    const after = await back.waitForScene((one) => one.layout?.regions[0]?.page === null);

    expect([listPageNames(during), listPageNames(beforeEnd), listPageNames(after)]).toStrictEqual([
      ['Tides one', null],
      ['Tides one', null],
      [null, null],
    ]);
  },
);

test('it refuses an instance that was retired', async () => {
  const ctx = await setupTest();
  const tides = await ctx.addWidget();

  await ctx.conversation.run('screens.retire', { instanceID: tides.instanceID });

  const result = await ctx.place({ instanceID: tides.instanceID });

  expect(result).toMatchObject({
    kind: 'refused',
    refusal: { kind: 'retired' },
  });
});

test('it starts a timed placement made just before the tab attaches', async () => {
  const ctx = await setupTest();
  const tide = await ctx.addWidget();

  ctx.tab.close();

  const back = await ctx.openTab('ses-desk', () =>
    ctx.place({ instanceID: tide.instanceID, minutes: 2 }),
  );

  const first = await back.waitForScene(
    (scene) => (scene.layout?.regions[0]?.page ?? null) !== null,
  );

  ctx.advance(120_001);

  const last = await back.waitForScene((scene) => scene.layout?.regions[0]?.page === null);

  expect([listPageNames(first), listPageNames(last)]).toStrictEqual([
    ['Tides one', null],
    [null, null],
  ]);
});

test('it keeps what a region shows when a new layout has a region of that name', async () => {
  const ctx = await setupTest();
  const tides = await ctx.addWidget({ name: 'Tides' });
  const moon = await ctx.addWidget({ name: 'Moon' });

  await ctx.place({ instanceID: tides.instanceID });
  await ctx.place({ region: 'side', instanceID: moon.instanceID });

  const changed = await ctx.conversation.run('screens.set-layout', {
    screenID: ctx.screenID,
    columns: ['1fr'],
    rows: ['1fr', '1fr'],
    regions: [
      { region: 'top', column: 1, row: 1 },
      { region: 'main', column: 1, row: 2 },
    ],
  });

  expect([changed, await ctx.waitForShown(null, 'Tides one')]).toStrictEqual([
    { emptied: ['side'] },
    [null, 'Tides one'],
  ]);
});

test('it names the private range in the rules for placing a widget', async () => {
  const ctx = await setupTest();

  const tides = await ctx.addWidget({
    manifest: { sources: [{ url: 'http://sensor.example/status', within: '192.168.4.0/24' }] },
  });

  const result = await ctx.place({ instanceID: tides.instanceID });

  expect([result, ctx.judged.findLast((call) => call.operation === 'screens.place')]).toMatchObject(
    [
      { kind: 'done', value: null },
      {
        operation: 'screens.place',
        contacts: [{ origin: 'http://sensor.example', within: '192.168.4.0/24' }],
      },
    ],
  );
});
