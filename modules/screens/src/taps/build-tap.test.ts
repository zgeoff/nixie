import { expect, test } from 'bun:test';
import { pickPage } from '../test-utils/pick-page.ts';
import { startScreensHost } from '../test-utils/start-screens-host.ts';

async function setupTest() {
  const host = await startScreensHost();

  // A screen that shows one widget in the region main.
  const showWidget = async (sessionID: 'ses-hall' | 'ses-desk', manifest = {}) => {
    const caller = sessionID === 'ses-hall' ? host.hall : host.desk;

    const tab = await host.openTab(sessionID);

    await caller.run('screens.switch', { isOn: true });

    const widget = await host.addWidget({ manifest });

    await host.fillScreen(tab.screenID, widget.instanceID);

    const scene = await tab.waitForScene(
      (one) => one.layout !== null && one.layout.regions.some((region) => region.page !== null),
    );

    const shownID = pickPage(scene).shownID;

    return {
      ...widget,
      tab,
      shownID,
      tap: (tap: { name?: string; data?: unknown; wantsWake?: boolean } = {}) =>
        caller.act('screens.tap', {
          shownID,
          region: 'main',
          name: 'refresh',
          wantsWake: false,
          ...tap,
        }),
    };
  };

  return { ...host, showWidget };
}

test('it gives a tap on a wall screen to the conversation, as from the screen, and wakes it', async () => {
  const ctx = await setupTest();
  const shown = await ctx.showWidget('ses-hall');
  const result = await shown.tap({ data: { day: 'today' }, wantsWake: true });

  expect([result, await ctx.readMessages()]).toMatchObject([
    { kind: 'done', value: { hasWoken: true } },
    [
      {
        from: { kind: 'actor', actorID: 'screen' },
        value: {
          screenID: shown.tab.screenID,
          screen: 'Hallway tablet',
          region: 'main',
          instanceID: shown.instanceID,
          instance: 'Tides one',
          revision: 1,
          name: 'refresh',
          data: '{"day":"today"}',
        },
        wakes: true,
      },
    ],
  ]);
});

test('it refuses a tap on a screen that is switched off', async () => {
  const ctx = await setupTest();
  const shown = await ctx.showWidget('ses-hall');

  await ctx.hall.run('screens.switch', { isOn: false });

  const result = await shown.tap();

  expect(result).toMatchObject({ kind: 'refused', refusal: { kind: 'not-shown-now' } });
});

test("it never gives a tap in your own browser as your message, but as the page's", async () => {
  const ctx = await setupTest();
  const shown = await ctx.showWidget('ses-desk');

  await shown.tap({ wantsWake: true });

  const [message] = await ctx.readMessages();

  expect(message?.from).toStrictEqual({ kind: 'feature', name: 'screens' });
});

test('it stores a tap that asks for no wake, and leaves the assistant asleep', async () => {
  const ctx = await setupTest();
  const shown = await ctx.showWidget('ses-hall');

  await shown.tap();

  const messages = await ctx.readMessages();

  expect(messages).toMatchObject([{ value: { data: null }, wakes: false }]);
});

test('it refuses a tap for something that the region no longer shows', async () => {
  const ctx = await setupTest();
  const shown = await ctx.showWidget('ses-hall');

  await ctx.conversation.run('screens.place', {
    screenID: shown.tab.screenID,
    region: 'main',
    instanceID: null,
  });

  const result = await shown.tap();

  expect(result).toMatchObject({
    kind: 'refused',
    refusal: { kind: 'not-shown-now' },
  });
});

test("it refuses a tap for what another browser's screen shows", async () => {
  const ctx = await setupTest();
  const shown = await ctx.showWidget('ses-hall');

  await ctx.openTab('ses-desk');

  const result = await ctx.desk.act('screens.tap', {
    shownID: shown.shownID,
    region: 'main',
    name: 'refresh',
    wantsWake: true,
  });

  expect(result).toMatchObject({ kind: 'refused', refusal: { kind: 'not-shown-now' } });
});

test('it refuses the second tap of a region within one second', async () => {
  const ctx = await setupTest();
  const shown = await ctx.showWidget('ses-hall');
  const first = await shown.tap();
  const second = await shown.tap();

  ctx.advance(1000);

  expect([first, second, await shown.tap()]).toMatchObject([
    { kind: 'done' },
    { kind: 'refused', refusal: { kind: 'too-many' } },
    { kind: 'done' },
  ]);
});

test('it wakes the assistant 6 times an hour for one screen, over a restart, and stores the rest', async () => {
  const ctx = await setupTest();
  const shown = await ctx.showWidget('ses-hall');

  const woken: unknown[] = [];

  for (let count = 0; count < 6; count += 1) {
    ctx.advance(60_000);

    const result = await shown.tap({ wantsWake: true });

    woken.push(result);
  }

  await ctx.restart();

  ctx.advance(60_000);

  const seventh = await shown.tap({ wantsWake: true });

  ctx.advance(54 * 60_000);

  const later = await shown.tap({ wantsWake: true });

  expect([...woken, seventh, later]).toMatchObject(
    [true, true, true, true, true, true, false, true].map((hasWoken) => ({
      kind: 'done',
      value: { hasWoken },
    })),
  );
});

test('it refuses an event that the widget does not declare, or whose data does not fit', async () => {
  const ctx = await setupTest();

  const shown = await ctx.showWidget('ses-hall', {
    events: {
      pick: { type: 'object', properties: { port: { type: 'string' } }, required: ['port'] },
    },
  });

  const refused = { kind: 'refused', refusal: { kind: 'not-declared' } };

  expect([
    await shown.tap({ name: 'refresh' }),
    await shown.tap({ name: 'pick', data: { port: 3 } }),
    await shown.tap({ name: 'constructor' }),
    await shown.tap({ name: 'pick', data: { port: 'North' } }),
  ]).toMatchObject([refused, refused, refused, { kind: 'done' }]);
});

test('it refuses more than 2 KiB of data, counted as bytes', async () => {
  const ctx = await setupTest();
  const shown = await ctx.showWidget('ses-hall');

  expect([
    await shown.tap({ data: 'é'.repeat(1024) }),
    await shown.tap({ data: 'é'.repeat(1023) }),
  ]).toMatchObject([{ kind: 'invalid' }, { kind: 'done' }]);
});

test('it keeps what a page sent when you forget its widget', async () => {
  const ctx = await setupTest();
  const shown = await ctx.showWidget('ses-hall');

  await shown.tap({ data: { day: 'today' } });

  await ctx.conversation.run('screens.set-layout', {
    screenID: shown.tab.screenID,
    clear: true,
  });

  await ctx.conversation.run('screens.retire', { instanceID: shown.instanceID });
  await ctx.conversation.run('screens.retire', { widgetID: shown.widgetID });

  await ctx.desk.run('screens.forget-widget', {
    widgetID: shown.widgetID,
    name: 'Tides',
    instanceIDs: [shown.instanceID],
  });

  const taps = await ctx.readKind('screens.tapped');
  const instances = await ctx.readKind('screens.instance-changed');
  const messages = await ctx.readMessages();

  expect({
    kinds: [...taps, ...instances].map((read) => read.kind),
    messages: messages.map((message) => message.value),
  }).toStrictEqual({
    kinds: ['present', 'erased'],
    messages: [expect.objectContaining({ instance: 'Tides one' })],
  });
});
