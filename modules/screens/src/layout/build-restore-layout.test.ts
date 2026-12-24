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

test('it puts a layout on another screen than the one it was saved on', async () => {
  const ctx = await setupTest();
  const hall = await ctx.openTab('ses-hall');
  const tides = await ctx.addWidget();

  await ctx.hall.run('screens.switch', { isOn: true });
  await ctx.fillScreen(ctx.deskTab.screenID, tides.instanceID);

  const layoutID = await ctx.writeLayout('Morning');

  await ctx.restore(layoutID, hall.screenID);

  const scene = await hall.waitForScene((one) => one.layout !== null);

  expect(scene.layout?.regions[0]?.page?.instanceID).toBe(tides.instanceID);
});

test('it keeps a widget from being retired while a saved layout holds it', async () => {
  const ctx = await setupTest();
  const tides = await ctx.addWidget();

  await ctx.fillScreen(ctx.deskTab.screenID, tides.instanceID);

  const layoutID = await ctx.writeLayout('Morning');

  await ctx.conversation.run('screens.set-layout', { screenID: ctx.deskTab.screenID, clear: true });

  const refused = await ctx.conversation.act('screens.retire', { widgetID: tides.widgetID });

  await ctx.conversation.run('screens.remove-layout', { layoutID });

  const retired = await ctx.conversation.act('screens.retire', { widgetID: tides.widgetID });

  expect([refused, retired]).toMatchObject([
    {
      kind: 'refused',
      refusal: { kind: 'in-use', places: ['in the saved layout Morning of Desk browser'] },
    },
    { kind: 'done' },
  ]);
});

test('it replaces a layout that was saved under the same name', async () => {
  const ctx = await setupTest();
  const tides = await ctx.addWidget();

  await ctx.fillScreen(ctx.deskTab.screenID, tides.instanceID);

  const first = await ctx.writeLayout('Morning');
  const second = await ctx.writeLayout('Morning');
  const listed = await ctx.conversation.run('screens.list');

  expect([second === first, listed]).toMatchObject([
    true,
    [{ savedLayouts: [{ layoutID: first, name: 'Morning' }] }],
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
