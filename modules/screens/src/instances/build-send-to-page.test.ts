import { expect, test } from 'bun:test';
import { pickPage } from '../test-utils/pick-page.ts';
import { startScreensHost } from '../test-utils/start-screens-host.ts';

async function setupTest() {
  const host = await startScreensHost();
  const tides = await host.addWidget({ inputs: { port: 'North' } });

  return { ...host, ...tides };
}

test('it sends a message to each screen that shows the instance, under the page of that screen', async () => {
  const ctx = await setupTest();
  const hall = await ctx.openTab('ses-hall');
  const desk = await ctx.openTab('ses-desk');

  await ctx.hall.run('screens.switch', { isOn: true });
  await ctx.fillScreen(hall.screenID, ctx.instanceID);
  await ctx.fillScreen(desk.screenID, ctx.instanceID);

  const scenes = await Promise.all(
    [hall, desk].map((tab) =>
      tab.waitForScene((scene) => (scene.layout?.regions[0]?.page ?? null) !== null),
    ),
  );

  await ctx.conversation.run('screens.send-to-page', {
    instanceID: ctx.instanceID,
    data: { color: 'teal' },
  });

  const sent = [hall, desk].map((tab) =>
    tab.received.filter((message) => message.kind === 'message'),
  );

  expect(sent).toStrictEqual(
    scenes.map((scene) => [
      { kind: 'message', shownID: pickPage(scene).shownID, data: { color: 'teal' } },
    ]),
  );
});

test('it counts a page that reports itself as soon as its tab connects again', async () => {
  const ctx = await setupTest();
  const before = await ctx.openTab('ses-desk');

  await ctx.fillScreen(before.screenID, ctx.instanceID);

  const scene = await before.waitForScene((one) => (one.layout?.regions[0]?.page ?? null) !== null);

  const page = pickPage(scene);

  before.close();

  const after = await ctx.openTab('ses-desk');

  after.report({
    kind: 'views',
    views: [
      { viewID: 'view-1', shownID: page.shownID, inputKey: page.inputKey, handlers: ['onMessage'] },
    ],
  });

  await after.waitForScene();

  const sent = await ctx.conversation.run('screens.send-to-page', {
    instanceID: ctx.instanceID,
    data: { color: 'teal' },
  });

  expect(sent).toStrictEqual({ sent: 1 });
});

test('it refuses a merge that takes the inputs past 16 KiB', async () => {
  const ctx = await setupTest();

  const instanceID = ctx.instanceID;

  await ctx.conversation.run('screens.set-inputs', {
    instanceID,
    merge: { port: 'N'.repeat(10 * 1024) },
  });

  const result = await ctx.conversation.act('screens.set-inputs', {
    instanceID,
    merge: { unit: 'm'.repeat(10 * 1024) },
  });

  expect(result).toMatchObject({
    kind: 'refused',
    refusal: {
      kind: 'inputs-do-not-fit',
      instances: [{ name: 'Tides one', problems: ['The inputs are larger than 16 KiB.'] }],
    },
  });
});
