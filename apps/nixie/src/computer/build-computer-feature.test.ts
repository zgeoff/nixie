import { expect, onTestFinished, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildControl, openUserPage } from '@heynixie/computer/test-utils';
import { CONVERSATION_THREAD_ID } from '@heynixie/conversation';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { startAssistantTestHost } from '../loop/test-utils/start-assistant-test-host.ts';
import { buildJourneyClock } from '../test-utils/build-journey-clock.ts';
import { writeInstalledStore } from '../test-utils/write-installed-store.ts';
import { startComputerJourney } from './test-utils/start-computer-journey.ts';

async function setupTest() {
  const folder = await mkdtemp(join(tmpdir(), 'nixie-computer-'));

  // the store closes before its folder goes
  const opened: { stop: (() => Promise<void>) | null } = { stop: null };

  onTestFinished(async () => {
    await opened.stop?.();

    await rm(folder, { recursive: true, force: true });
  });

  const clock = buildJourneyClock(Date.now());

  const started = await startComputerJourney({
    store: await writeInstalledStore(folder),
    clock,
    webDir: null,
    replies: [{ text: 'Thank you.' }],
  });

  opened.stop = started.stop;

  return {
    ...started,
    clock,

    // Opens your page with the live view, and gives the ID that a take-over names.
    openLiveView: async () => {
      const watched = await started.nixie.you.act('computer.watch', {});

      const connection = started.nixie.connections?.find(
        (candidate) => candidate.operation === 'computer.watch',
      );

      invariant(watched.kind === 'done', () => `no live view: ${JSON.stringify(watched)}`);
      invariant(connection !== undefined, 'the computer has a live view');

      const page = await openUserPage(connection, watched.value);

      return page.connectionID;
    },

    // Opens a page, and keeps the browser at it until the test lets go.
    holdBrowser: async () => {
      const held = Promise.withResolvers<null>();

      started.desktop.web.set('https://tide.example/', {});

      started.desktop.reply = (ask) => (ask.kind === 'open' ? held.promise : null);

      const opening = started.assistant.act('computer.browser-open', {
        url: 'https://tide.example/',
      });

      await waitFor(() => {
        expect(started.desktop.asked).toHaveLength(1);
      });

      return {
        letGo: async () => {
          held.resolve(null);

          await opening;
        },
      };
    },
    readView: async () => {
      const shot = await started.assistant.act('computer.screenshot', {});

      invariant(shot.kind === 'done', () => `no picture came: ${JSON.stringify(shot)}`);

      return shot.value.viewID;
    },
  };
}

test('it starts a turn when nobody takes over the computer within the hour', async () => {
  const testHost = await startAssistantTestHost([{ text: 'I will try again tomorrow.' }]);

  const nixie = testHost.nixie;

  const assistant = nixie.host.capability(nixie.actors.assistant, ['computer.hand-over'], {
    cause: [{ type: 'threads.thread', id: CONVERSATION_THREAD_ID }],
  });

  await assistant.act('computer.hand-over', { reason: 'The shop asks for a code' });

  testHost.advanceClock(3_600_000);

  await waitFor(() => {
    expect(testHost.scripted.requests).toHaveLength(1);
  });

  expect(JSON.stringify(testHost.scripted.requests[0]?.messages)).toContain(
    'Nobody took over the computer in the 60 min since you asked, so the ask is gone.',
  );
});

test.each([
  ['the site in capitals', 'reef.example', 'https://REEF.example/'],
  ['the site with www', 'reef.example', 'https://www.reef.example/'],
  ['the site on another port', 'reef.example', 'http://reef.example:8080/'],
  ['a subdomain of the site', 'https://www.reef.example/in', 'https://cdn.reef.example/'],
  ['the xn-- form of the site', 'bücher.example', 'https://xn--bcher-kva.example/'],
  ['the site in its own letters', 'xn--bcher-kva.example', 'https://bücher.example/'],
])(
  'it asks the browser for no page of a place you blocked, written as %s',
  async (_title, blocked, url) => {
    const ctx = await setupTest();

    await ctx.nixie.you.act('places.block', { place: blocked });

    const opened = await ctx.assistant.act('computer.browser-open', { url });

    expect({ opened: JSON.stringify(opened), asked: ctx.desktop.asked }).toStrictEqual({
      opened: expect.stringContaining('deny-blocked'),
      asked: [],
    });
  },
);

test('it follows no link to a place you blocked', async () => {
  const ctx = await setupTest();

  ctx.desktop.web.set('https://tide.example/', {
    controls: [
      buildControl({
        role: 'link',
        name: 'Reef',
        address: 'https://reef.example/',
        isPlainLink: true,
      }),
    ],
  });

  await ctx.nixie.you.act('places.block', { place: 'reef.example' });

  const opened = await ctx.assistant.act('computer.browser-open', { url: 'https://tide.example/' });

  invariant(opened.kind === 'done', () => `the page did not open: ${JSON.stringify(opened)}`);

  const clicked = await ctx.assistant.act('computer.browser-click', {
    viewID: opened.value.viewID,
    control: 'E1',
  });

  expect({
    clicked: JSON.stringify(clicked),
    asked: ctx.desktop.asked.map((ask) => ask.kind),
  }).toStrictEqual({ clicked: expect.stringContaining('deny-blocked'), asked: ['open'] });
});

test('it keeps a page from the assistant, and closes its tab, when a site redirects to a place you blocked', async () => {
  const ctx = await setupTest();

  ctx.desktop.web.set('https://tide.example/away', {
    address: 'https://www.reef.example/in',
    text: 'kept from the assistant',
  });

  await ctx.nixie.you.act('places.block', { place: 'reef.example' });

  const opened = await ctx.assistant.act('computer.browser-open', {
    url: 'https://tide.example/away',
  });

  expect({ opened, tabs: [...ctx.desktop.tabs.keys()] }).toStrictEqual({
    opened: expect.objectContaining({
      kind: 'refused',
      refusal: { kind: 'site-denied', message: expect.stringContaining('deny-blocked') },
    }),
    tabs: [],
  });
});

test('it names no words of a place you blocked when you hand the computer back', async () => {
  const ctx = await setupTest();

  ctx.desktop.web.set('https://tide.example/', {});

  await ctx.nixie.you.act('places.block', { place: 'reef.example' });
  await ctx.assistant.act('computer.browser-open', { url: 'https://tide.example/' });

  const connectionID = await ctx.openLiveView();

  await ctx.nixie.you.act('computer.take-over', { connectionID });

  ctx.desktop.front = {
    kind: 'browser',
    tab: 't1',
    page: 2,
    address: 'https://www.reef.example/in',
    title: 'Reef',
  };

  const handed = await ctx.nixie.you.act('computer.hand-back', { connectionID });

  await waitFor(() => {
    expect(ctx.scripted.requests).toHaveLength(1);
  });

  const messages = JSON.stringify(ctx.scripted.requests[0]?.messages);

  expect(handed.kind).toBe('done');
  expect(messages).toContain('t1 tide.example');
  expect(messages).not.toMatch(/reef|what the window says/iu);
});

test('it refuses your change of a place while the assistant acts in the browser, and takes it once that is done', async () => {
  const ctx = await setupTest();
  const browser = await ctx.holdBrowser();
  const during = await ctx.nixie.you.act('places.mark', { place: 'reef.example' });

  await browser.letGo();

  ctx.clock.advance(5000);

  const after = await ctx.nixie.you.act('places.mark', { place: 'reef.example' });

  expect([during, after]).toMatchObject([
    { kind: 'refused', refusal: { kind: 'assistant-acting' } },
    { kind: 'done', value: { isNew: true } },
  ]);
});

test('it takes a change of a place from the assistant and from a host command while the assistant acts in the browser', async () => {
  const ctx = await setupTest();

  const host = ctx.nixie.host.capability(ctx.nixie.actors.host, ['places.mark']);

  await ctx.nixie.you.act('places.mark', { place: 'reef.example' });

  const browser = await ctx.holdBrowser();
  const blocked = await ctx.assistant.act('places.block', { place: 'reef.example' });
  const marked = await host.act('places.mark', { place: 'shop.example' });

  await browser.letGo();

  expect([blocked.kind, marked.kind]).toStrictEqual(['done', 'done']);
});

test.each([
  ['a click', 'computer.screen-click', { x: 640, y: 400 }],
  ['a right click', 'computer.screen-click', { x: 640, y: 400, button: 'right' }],
  ['typing', 'computer.screen-type', { text: 'spring' }],
  ['a key press', 'computer.screen-type', { keys: 'Enter' }],
])(
  'it offers for %s a rule that holds for every click and all typing on that site',
  async (_act, operation, input) => {
    const ctx = await setupTest();

    ctx.desktop.web.set('https://tide.example/', {});

    await ctx.assistant.act('computer.browser-open', { url: 'https://tide.example/' });

    const viewID = await ctx.readView();
    const asked = await ctx.assistant.actByName(operation, { viewID, ...input });

    expect(asked).toHaveProperty('reason.detail.always', {
      name: `always ${operation}`,
      ruling: 'allow',
      effects: ['computer.screen-act'],
      actors: [ctx.nixie.actors.assistant.id],
      uses: [{ type: 'computer.desktop', in: [expect.stringMatching(/^dsk_/u)] }],
      impact: {
        price: { atMost: 0 },
        destinations: [{ kind: 'host', in: ['tide.example'] }],
      },
    });
  },
);
