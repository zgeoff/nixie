import { expect, test } from 'bun:test';
import { z } from 'zod';
import { pickPage } from '../test-utils/pick-page.ts';
import { startScreensHost } from '../test-utils/start-screens-host.ts';

async function setupTest() {
  const host = await startScreensHost();
  const tab = await host.openTab('ses-desk');

  await host.desk.run('screens.switch', { isOn: true });

  await host.conversation.run('screens.set-layout', {
    screenID: tab.screenID,
    columns: ['1fr'],
    rows: ['1fr'],
    regions: [{ region: 'main', column: 1, row: 1 }],
  });

  // Waits for a page in the region, one that is not the named showing, and gives its ID.
  const waitForPage = async (before: string | null = null) => {
    const scene = await tab.waitForScene((one) => {
      const page = one.layout?.regions[0]?.page;

      return page !== undefined && page !== null && page.shownID !== before;
    });

    return pickPage(scene).shownID;
  };

  // Taps the page of the region from the browser of the user's.
  const tap = (shownID: string) =>
    host.desk.act('screens.tap', {
      shownID,
      region: 'main',
      name: 'refresh',
      wantsWake: true,
    });

  const readEachThread = async () => {
    const conversation = await host.readMessages('conversation');
    const allotment = await host.readMessages('allotment');

    return { conversation: conversation.length, allotment: allotment.length };
  };

  return { ...host, screenID: tab.screenID, waitForPage, tap, readEachThread };
}

test('it gives a tap to the thread that placed the page, and to no other', async () => {
  const ctx = await setupTest();
  const widget = await ctx.addWidget();

  await ctx.allotment.run('screens.place', {
    screenID: ctx.screenID,
    region: 'main',
    instanceID: widget.instanceID,
  });

  const shownID = await ctx.waitForPage();
  const result = await ctx.tap(shownID);

  expect(result).toMatchObject({ kind: 'done', value: { hasWoken: true } });

  const heard = await ctx.readEachThread();

  expect(heard).toStrictEqual({ conversation: 0, allotment: 1 });
});

test('it gives a tap on a page that you placed to the thread that published the widget', async () => {
  const ctx = await setupTest();
  const widget = await ctx.addWidget();

  await ctx.desk.run('screens.place', {
    screenID: ctx.screenID,
    region: 'main',
    instanceID: widget.instanceID,
  });

  const shownID = await ctx.waitForPage();

  await ctx.tap(shownID);

  const heard = await ctx.readEachThread();

  expect(heard).toStrictEqual({ conversation: 1, allotment: 0 });
});

test('it gives a tap after you restore a layout to the thread that published the widget', async () => {
  const ctx = await setupTest();
  const draft = await ctx.addDraft();

  await ctx.allotment.run('screens.publish-widget', { widgetID: draft, revision: 1 });

  const added = await ctx.allotment.run('screens.add-instance', {
    widgetID: draft,
    name: 'Seed list',
    inputs: {},
  });

  await ctx.allotment.run('screens.place', {
    screenID: ctx.screenID,
    region: 'main',
    instanceID: z.object({ instanceID: z.string() }).parse(added).instanceID,
  });

  const before = await ctx.waitForPage();

  const saved = await ctx.desk.run('screens.save-layout', {
    screenID: ctx.screenID,
    name: 'Beds',
  });

  await ctx.desk.run('screens.restore-layout', {
    screenID: ctx.screenID,
    layoutID: z.object({ layoutID: z.string() }).parse(saved).layoutID,
  });

  const restored = await ctx.waitForPage(before);
  const result = await ctx.tap(restored);

  expect(result).toMatchObject({ kind: 'done', value: { hasWoken: true } });

  const heard = await ctx.readEachThread();

  expect(heard).toStrictEqual({ conversation: 0, allotment: 1 });
});

test('it records a tap that no thread caused, tells nobody, and wakes nobody', async () => {
  const ctx = await setupTest();
  const draft = await ctx.addDraft();

  await ctx.desk.run('screens.publish-widget', { widgetID: draft, revision: 1 });

  const added = await ctx.desk.run('screens.add-instance', {
    widgetID: draft,
    name: 'Seed list',
    inputs: {},
  });

  await ctx.desk.run('screens.place', {
    screenID: ctx.screenID,
    region: 'main',
    instanceID: z.object({ instanceID: z.string() }).parse(added).instanceID,
  });

  const shownID = await ctx.waitForPage();
  const result = await ctx.tap(shownID);
  const recorded = await ctx.readKind('screens.tapped');

  expect(result).toMatchObject({ kind: 'done', value: { hasWoken: false } });
  expect(recorded).toHaveLength(1);

  const heard = await ctx.readEachThread();

  expect(heard).toStrictEqual({ conversation: 0, allotment: 0 });
});

test('it takes a tap on a page whose placing thread has ended, and tells nobody', async () => {
  const ctx = await setupTest();
  const widget = await ctx.addWidget();

  await ctx.allotment.run('screens.place', {
    screenID: ctx.screenID,
    region: 'main',
    instanceID: widget.instanceID,
  });

  const shownID = await ctx.waitForPage();

  await ctx.finishThread('allotment');

  const result = await ctx.tap(shownID);

  expect(result).toMatchObject({ kind: 'done' });

  const heard = await ctx.readEachThread();

  expect(heard).toStrictEqual({ conversation: 0, allotment: 0 });
});
