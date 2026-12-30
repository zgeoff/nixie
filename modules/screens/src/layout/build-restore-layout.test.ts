import { expect, test } from 'bun:test';
import { z } from 'zod';
import { startScreensHost } from '../test-utils/start-screens-host.ts';

async function setupTest() {
  const host = await startScreensHost();
  const desk = await host.openTab('ses-desk');

  const saved = z.object({ layoutID: z.string() });

  const writeLayout = async (name: string): Promise<string> => {
    const value = await host.conversation.run('screens.save-layout', {
      screenID: desk.screenID,
      name,
    });

    return saved.parse(value).layoutID;
  };

  const restore = (layoutID: string, screenID = desk.screenID) =>
    host.conversation.run('screens.restore-layout', { screenID, layoutID });

  return { ...host, deskTab: desk, writeLayout, restore };
}

test('it brings back the grid and its pages, with the inputs of today', async () => {
  const ctx = await setupTest();
  const tides = await ctx.addWidget({ inputs: { port: 'North' } });

  await ctx.fillScreen(ctx.deskTab.screenID, tides.instanceID);

  const layoutID = await ctx.writeLayout('Morning');

  await ctx.conversation.run('screens.set-layout', { screenID: ctx.deskTab.screenID, clear: true });

  await ctx.conversation.run('screens.set-inputs', {
    instanceID: tides.instanceID,
    merge: { port: 'South' },
  });

  await ctx.deskTab.waitForScene((scene) => scene.layout === null);

  const restored = await ctx.restore(layoutID);
  const scene = await ctx.deskTab.waitForScene((one) => one.layout !== null);

  expect([restored, scene.layout?.regions[0]?.page?.inputs]).toStrictEqual([
    { emptied: [] },
    { port: 'South' },
  ]);
});

test('it refuses a layout that was saved on another screen', async () => {
  const ctx = await setupTest();
  const hall = await ctx.openTab('ses-hall');
  const tides = await ctx.addWidget();

  await ctx.hall.run('screens.switch', { isOn: true });
  await ctx.fillScreen(ctx.deskTab.screenID, tides.instanceID);

  const layoutID = await ctx.writeLayout('Morning');

  const refused = await ctx.conversation.act('screens.restore-layout', {
    screenID: hall.screenID,
    layoutID,
  });

  expect(refused).toMatchObject({ kind: 'refused', refusal: { kind: 'missing' } });
});

test('it keeps an instance from being retired while a saved layout holds it', async () => {
  const ctx = await setupTest();
  const tides = await ctx.addWidget();

  await ctx.fillScreen(ctx.deskTab.screenID, tides.instanceID);

  const layoutID = await ctx.writeLayout('Morning');

  await ctx.conversation.run('screens.set-layout', { screenID: ctx.deskTab.screenID, clear: true });

  const refused = await ctx.conversation.act('screens.retire', { instanceID: tides.instanceID });

  await ctx.conversation.run('screens.remove-layout', { layoutID });

  const retired = await ctx.conversation.act('screens.retire', { instanceID: tides.instanceID });

  expect([refused, retired]).toMatchObject([
    {
      kind: 'refused',
      refusal: { kind: 'in-use', places: ['in the saved layout Morning of Desk browser'] },
    },
    { kind: 'done' },
  ]);
});

test('it keeps an instance from being retired while a timed page covers it in a saved layout', async () => {
  const ctx = await setupTest();
  const tides = await ctx.addWidget({ name: 'Tides' });
  const moon = await ctx.addWidget({ name: 'Moon' });

  const screenID = ctx.deskTab.screenID;

  await ctx.fillScreen(screenID, tides.instanceID);

  await ctx.conversation.run('screens.place', {
    screenID,
    region: 'main',
    instanceID: moon.instanceID,
    minutes: 5,
    atEnd: 'previous',
  });

  await ctx.writeLayout('Morning');
  await ctx.conversation.run('screens.set-layout', { screenID, clear: true });

  const during = await ctx.conversation.act('screens.retire', { instanceID: tides.instanceID });

  ctx.advance(5 * 60_000);

  const after = await ctx.conversation.act('screens.retire', { instanceID: tides.instanceID });

  const inUse = { kind: 'in-use', places: ['in the saved layout Morning of Desk browser'] };

  expect([during, after]).toMatchObject([
    { kind: 'refused', refusal: inUse },
    { kind: 'refused', refusal: inUse },
  ]);
});

test('it replaces a layout that was saved under the same name', async () => {
  const ctx = await setupTest();
  const tides = await ctx.addWidget();

  await ctx.fillScreen(ctx.deskTab.screenID, tides.instanceID);

  const first = await ctx.writeLayout('Morning');
  const second = await ctx.writeLayout('Morning');

  const listed = await ctx.conversation.run('screens.list-layouts', {
    screenID: ctx.deskTab.screenID,
  });

  expect([second === first, listed]).toStrictEqual([
    true,
    [{ layoutID: first, name: 'Morning', savedAt: expect.any(Number) }],
  ]);
});

test('it leaves a region blank, and names it, when the minutes of what was saved there ran out', async () => {
  const ctx = await setupTest();
  const tides = await ctx.addWidget();

  const screenID = ctx.deskTab.screenID;

  await ctx.fillScreen(screenID, tides.instanceID);

  await ctx.conversation.run('screens.place', {
    screenID,
    region: 'main',
    instanceID: tides.instanceID,
    minutes: 5,
  });

  const layoutID = await ctx.writeLayout('Morning');

  await ctx.conversation.run('screens.set-layout', { screenID, clear: true });
  await ctx.deskTab.waitForScene((scene) => scene.layout === null);

  ctx.advance(5 * 60_000);

  const restored = await ctx.restore(layoutID);
  const scene = await ctx.deskTab.waitForScene((one) => one.layout !== null);

  expect([restored, scene.layout?.regions[0]?.page]).toStrictEqual([{ emptied: ['main'] }, null]);
});

test('it brings back a timed page for the rest of its minutes, then what the page covered', async () => {
  const ctx = await setupTest();
  const tides = await ctx.addWidget({ name: 'Tides' });
  const moon = await ctx.addWidget({ name: 'Moon' });

  const screenID = ctx.deskTab.screenID;

  await ctx.fillScreen(screenID, tides.instanceID);

  await ctx.conversation.run('screens.place', {
    screenID,
    region: 'main',
    instanceID: moon.instanceID,
    minutes: 5,
    atEnd: 'previous',
  });

  const layoutID = await ctx.writeLayout('Morning');

  await ctx.conversation.run('screens.set-layout', { screenID, clear: true });
  await ctx.deskTab.waitForScene((scene) => scene.layout === null);

  ctx.advance(3 * 60_000);

  await ctx.restore(layoutID);

  const during = await ctx.deskTab.waitForScene((one) => one.layout !== null);

  ctx.advance(2 * 60_000);

  const after = await ctx.deskTab.waitForScene(
    (one) => one.layout?.regions[0]?.page?.name !== 'Moon one',
  );

  expect([during, after].map((scene) => scene.layout?.regions[0]?.page?.name)).toStrictEqual([
    'Moon one',
    'Tides one',
  ]);
});

test('it brings back what a timed page covered when the minutes of that page ran out', async () => {
  const ctx = await setupTest();
  const tides = await ctx.addWidget({ name: 'Tides' });
  const moon = await ctx.addWidget({ name: 'Moon' });

  const screenID = ctx.deskTab.screenID;

  await ctx.fillScreen(screenID, tides.instanceID);

  await ctx.conversation.run('screens.place', {
    screenID,
    region: 'main',
    instanceID: moon.instanceID,
    minutes: 5,
    atEnd: 'previous',
  });

  const layoutID = await ctx.writeLayout('Morning');

  await ctx.conversation.run('screens.set-layout', { screenID, clear: true });
  await ctx.deskTab.waitForScene((scene) => scene.layout === null);

  ctx.advance(5 * 60_000);

  const restored = await ctx.restore(layoutID);
  const scene = await ctx.deskTab.waitForScene((one) => one.layout !== null);

  expect([restored, scene.layout?.regions[0]?.page?.name]).toStrictEqual([
    { emptied: [] },
    'Tides one',
  ]);
});

test('it saves what shows once a timed page is over, and not that page', async () => {
  const ctx = await setupTest();
  const tides = await ctx.addWidget({ name: 'Tides' });
  const moon = await ctx.addWidget({ name: 'Moon' });

  const screenID = ctx.deskTab.screenID;

  await ctx.fillScreen(screenID, tides.instanceID);

  await ctx.conversation.run('screens.place', {
    screenID,
    region: 'main',
    instanceID: moon.instanceID,
    minutes: 5,
    atEnd: 'previous',
  });

  ctx.advance(5 * 60_000);

  const layoutID = await ctx.writeLayout('Morning');

  await ctx.conversation.run('screens.set-layout', { screenID, clear: true });
  await ctx.deskTab.waitForScene((scene) => scene.layout === null);
  await ctx.restore(layoutID);

  const scene = await ctx.deskTab.waitForScene((one) => one.layout !== null);

  expect(scene.layout?.regions[0]?.page?.name).toBe('Tides one');
});

test('it restores an offline screen with the private range in the rules', async () => {
  const ctx = await setupTest();

  const tides = await ctx.addWidget({
    manifest: { sources: [{ url: 'http://sensor.example/status', within: '192.168.4.0/24' }] },
  });

  await ctx.fillScreen(ctx.deskTab.screenID, tides.instanceID);

  const layoutID = await ctx.writeLayout('Morning');

  ctx.deskTab.close();
  ctx.advance(61_000);

  await ctx.conversation.run('screens.set-layout', { screenID: ctx.deskTab.screenID, clear: true });

  const result = await ctx.conversation.act('screens.restore-layout', {
    screenID: ctx.deskTab.screenID,
    layoutID,
  });

  const reopened = await ctx.openTab('ses-desk');

  const scene = await reopened.waitForScene(
    (one) => (one.layout?.regions[0]?.page ?? null) !== null,
  );

  expect([
    result,
    ctx.judged.findLast((call) => call.operation === 'screens.restore-layout'),
    scene.layout?.regions[0]?.page?.name,
  ]).toMatchObject([
    { kind: 'done', value: { emptied: [] } },
    {
      operation: 'screens.restore-layout',
      contacts: [{ origin: 'http://sensor.example', within: '192.168.4.0/24' }],
    },
    'Tides one',
  ]);
});

test('it keeps the duration of a waiting placement when saving and restoring offline', async () => {
  const ctx = await setupTest();
  const tide = await ctx.addWidget({ name: 'Tides' });

  const screenID = ctx.deskTab.screenID;

  await ctx.fillScreen(screenID, tide.instanceID);

  ctx.deskTab.close();
  ctx.advance(61_000);

  await ctx.conversation.run('screens.place', {
    screenID,
    region: 'main',
    instanceID: tide.instanceID,
    minutes: 2,
  });

  const layoutID = await ctx.writeLayout('Morning');

  await ctx.conversation.run('screens.set-layout', { screenID, clear: true });
  await ctx.restore(layoutID);

  ctx.advance(10 * 60_000);

  const back = await ctx.openTab('ses-desk');
  const during = await back.waitForScene((one) => (one.layout?.regions[0]?.page ?? null) !== null);

  ctx.advance(2 * 60_000);

  const after = await back.waitForScene((one) => one.layout?.regions[0]?.page === null);

  expect([during.layout?.regions[0]?.page?.name, after.layout?.regions[0]?.page]).toStrictEqual([
    'Tides one',
    null,
  ]);
});
