import { expect, test } from 'bun:test';
import { startScreensHost } from '../test-utils/start-screens-host.ts';

async function setupTest() {
  const host = await startScreensHost();
  const desk = await host.openTab('ses-desk');
  const tides = await host.addWidget();

  return { ...host, ...tides, screenID: desk.screenID };
}

test('it gives the region of each place, and the name of a saved layout that holds the instance', async () => {
  const ctx = await setupTest();

  const screenID = ctx.screenID;

  await ctx.fillScreen(screenID, ctx.instanceID);
  await ctx.conversation.run('screens.save-layout', { screenID, name: 'Morning' });

  const both = await ctx.conversation.run('screens.list-widgets');

  await ctx.conversation.run('screens.set-layout', { screenID, clear: true });

  const saved = await ctx.conversation.run('screens.list-widgets');

  const shown = { screenID, region: 'main', layout: null };
  const kept = { screenID, region: 'main', layout: 'Morning' };

  expect([both, saved]).toMatchObject([
    [{ instances: [{ placements: [shown, kept] }] }],
    [{ instances: [{ placements: [kept] }] }],
  ]);
});

test('it gives a region once for an instance that covers itself there', async () => {
  const ctx = await setupTest();

  const screenID = ctx.screenID;

  await ctx.fillScreen(screenID, ctx.instanceID);

  await ctx.conversation.run('screens.place', {
    screenID,
    region: 'main',
    instanceID: ctx.instanceID,
    minutes: 5,
    atEnd: 'previous',
  });

  const listed = await ctx.conversation.run('screens.list-widgets');

  expect(listed).toMatchObject([
    { instances: [{ placements: [{ screenID, region: 'main', layout: null }] }] },
  ]);
});
