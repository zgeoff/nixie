import { expect, test } from 'bun:test';
import { waitForQuiet } from '@heynixie/kernel/test-utils';
import invariant from 'tiny-invariant';
import { askAbout } from '../test-utils/ask-about.ts';
import { askToChange } from '../test-utils/ask-to-change.ts';
import { denyHost } from '../test-utils/deny-host.ts';
import type { ComputerHostOptions } from '../test-utils/start-computer-host.ts';
import { startComputerHost } from '../test-utils/start-computer-host.ts';

async function setupTest(options: ComputerHostOptions = {}) {
  const host = await startComputerHost(options);

  host.desktop.web.set('https://tide.example/', { title: 'Tides' });

  await host.assistant.act('computer.browser-open', { url: 'https://tide.example/' });

  const shoot = async () => {
    const shot = await host.assistant.act('computer.screenshot', {});

    invariant(shot.kind === 'done', () => `no picture came: ${JSON.stringify(shot)}`);

    return shot.value;
  };

  return { ...host, shoot };
}

test('it pictures the screen and names the window in front', async () => {
  const ctx = await setupTest();
  const shot = await ctx.shoot();

  expect(shot).toMatchObject({
    front: {
      window: 'browser',
      tabID: 't1',
      address: 'https://tide.example/',
      title: 'A page',
    },
    isWatched: false,
    picture: expect.any(String),
  });
});

test('it refuses the picture of a popup on a denied site', async () => {
  const ctx = await setupTest({ policy: denyHost('reef.example') });

  ctx.desktop.front = {
    kind: 'other',
    window: '0x5',
    title: 'Reef',
    address: 'https://reef.example/offer',
  };

  const shot = await ctx.assistant.act('computer.screenshot', {});

  expect(shot).toMatchObject({ kind: 'refused', refusal: { kind: 'site-denied' } });
});

test('it refuses the picture of a screen that shows a denied site in a frame or behind the window in front', async () => {
  const ctx = await setupTest({ policy: denyHost('reef.example') });

  ctx.desktop.shown = ['https://tide.example', 'https://reef.example'];

  const shot = await ctx.assistant.act('computer.screenshot', {});

  expect(shot).toMatchObject({
    kind: 'refused',
    refusal: {
      kind: 'site-denied',
      message:
        'The screen shows a page or a tab of a site that a rule denies, so nothing of it was returned: you blocked reef.example',
    },
  });
});

test('it clicks the point in the window that the view showed', async () => {
  const ctx = await setupTest();
  const view = await ctx.shoot();

  const clicked = await ctx.assistant.act('computer.screen-click', {
    viewID: view.viewID,
    x: 640,
    y: 400,
  });

  expect(clicked).toMatchObject({ kind: 'done', value: { front: { tabID: 't1' } } });

  expect(ctx.desktop.asked.at(-1)).toStrictEqual({
    kind: 'screen-click',
    x: 640,
    y: 400,
    button: 'left',
    expect: { kind: 'browser', tab: 't1', page: 1, address: 'https://tide.example/' },
  });
});

test('it refuses a click once another window is in front', async () => {
  const ctx = await setupTest();
  const view = await ctx.shoot();

  ctx.desktop.front = { kind: 'other', window: '0x5', title: 'Save file' };

  const clicked = await ctx.assistant.act('computer.screen-click', {
    viewID: view.viewID,
    x: 1,
    y: 1,
  });

  expect(clicked).toMatchObject({ kind: 'refused', refusal: { kind: 'screen-changed' } });
});

test.each([
  ['computer.screen-click', { x: 640, y: 400 }],
  ['computer.screen-type', { text: 'spring' }],
  ['computer.screen-scroll', { x: 640, y: 400, by: 3 }],
])('it refuses %s on a view from before the user held the computer', async (name, input) => {
  const ctx = await setupTest();
  const view = await ctx.shoot();
  const page = await ctx.openPage();

  await ctx.user.act('computer.take-over', { connectionID: page.connectionID });
  await ctx.user.act('computer.hand-back', { connectionID: page.connectionID });

  const acted = await ctx.assistant.actByName(name, { viewID: view.viewID, ...input });

  expect(acted).toMatchObject({
    kind: 'refused',
    refusal: {
      kind: 'screen-changed',
      message:
        'Marlow held the computer after this was asked for, so the screen may have changed; take a new screenshot.',
    },
  });

  expect(ctx.desktop.asked.at(-1)?.kind).toBe('hand-back');
});

test('it leaves out a click that waited for the user to hand the computer back', async () => {
  const ctx = await setupTest();
  const page = await ctx.openPage();

  await ctx.user.act('computer.take-over', { connectionID: page.connectionID });

  const view = await ctx.shoot();

  const clicked = ctx.assistant.act('computer.screen-click', {
    viewID: view.viewID,
    x: 640,
    y: 400,
  });

  await waitForQuiet();

  await ctx.user.act('computer.hand-back', { connectionID: page.connectionID });

  await clicked;
  await waitForQuiet();

  expect(ctx.desktop.asked.at(-1)?.kind).toBe('hand-back');
});

test('it clicks on a view from after the user handed the computer back', async () => {
  const ctx = await setupTest();
  const page = await ctx.openPage();

  await ctx.user.act('computer.take-over', { connectionID: page.connectionID });
  await ctx.user.act('computer.hand-back', { connectionID: page.connectionID });

  const view = await ctx.shoot();

  const clicked = await ctx.assistant.act('computer.screen-click', {
    viewID: view.viewID,
    x: 640,
    y: 400,
  });

  expect(clicked.kind).toBe('done');
});

test('it refuses an act on the terminal, and names the tool for commands', async () => {
  const ctx = await setupTest();

  ctx.desktop.front = { kind: 'terminal' };

  const view = await ctx.shoot();

  const typed = await ctx.assistant.act('computer.screen-type', {
    viewID: view.viewID,
    text: 'ls',
  });

  expect(typed).toMatchObject({
    kind: 'refused',
    refusal: { kind: 'use-run', message: expect.stringContaining('computer_run') },
  });

  expect(ctx.desktop.asked.at(-1)?.kind).toBe('screen');
});

test.each([
  ['a window that shows no site', { kind: 'other', window: '0x5', title: 'Save file' }, 'asked'],
  ['a page', null, 'done'],
] as const)(
  'it counts typing in %s apart from typing in the browser',
  async (_case, front, kind) => {
    const ctx = await setupTest({ policy: askAbout('computer.window-act') });

    ctx.desktop.front = front;

    const view = await ctx.shoot();

    const typed = await ctx.assistant.act('computer.screen-type', {
      viewID: view.viewID,
      keys: 'Enter',
    });

    expect(typed.kind).toBe(kind);
  },
);

test('it marks the point on the picture of the card', async () => {
  const ctx = await setupTest({ policy: askToChange });
  const view = await ctx.shoot();

  await ctx.assistant.act('computer.screen-click', { viewID: view.viewID, x: 320, y: 600 });

  const listed = await ctx.user.act('kernel.questions', { state: 'open' });

  expect(listed).toMatchObject({
    value: [
      {
        description: {
          value: {
            sentence: 'Click a point on tide.example',
            fields: [
              { label: 'Page', value: 'https://tide.example/' },
              { label: 'Screen', point: { x: 0.25, y: 0.75 } },
            ],
          },
        },
      },
    ],
  });
});

test.each([
  [{}, 'Click a point on tide.example', 'Click'],
  [{ button: 'left' }, 'Click a point on tide.example', 'Click'],
  [{ button: 'right' }, 'Right-click a point on tide.example', 'Right-click'],
] as const)(
  'it names the button of a click with %j on the card',
  async (input, sentence, label) => {
    const ctx = await setupTest({ policy: askToChange });
    const view = await ctx.shoot();

    await ctx.assistant.act('computer.screen-click', { viewID: view.viewID, x: 1, y: 1, ...input });

    const listed = await ctx.user.act('kernel.questions', { state: 'open' });

    expect(listed).toMatchObject({
      value: [{ description: { value: { sentence, approveLabel: label } } }],
    });
  },
);

test.each([
  ['computer.screen-click', { x: 640, y: 400 }],
  ['computer.screen-type', { text: 'spring' }],
  ['computer.screen-scroll', { x: 640, y: 400, by: 3 }],
])('it refuses %s on a popup and asks nobody', async (name, input) => {
  const ctx = await setupTest({ policy: askToChange });

  ctx.desktop.front = {
    kind: 'other',
    window: '0x5',
    title: 'Offer',
    address: 'https://tide.example/offer',
    isBrowser: true,
  };

  const view = await ctx.shoot();
  const acted = await ctx.assistant.actByName(name, { viewID: view.viewID, ...input });

  expect(acted).toMatchObject({
    kind: 'refused',
    refusal: {
      kind: 'use-browser-open',
      message: expect.stringContaining('computer_browser_open'),
    },
  });
});

test.each([
  [84, 'refused'],
  [85, 'asked'],
] as const)(
  'it answers a click at row %d, where the page begins at row 85, with %s',
  async (y, kind) => {
    const ctx = await setupTest({ policy: askToChange });

    ctx.desktop.front = {
      kind: 'browser',
      tab: 't1',
      page: 1,
      address: 'https://tide.example/',
      title: 'Tides',
      pageTop: 85,
    };

    const view = await ctx.shoot();

    const clicked = await ctx.assistant.act('computer.screen-click', {
      viewID: view.viewID,
      x: 300,
      y,
    });

    expect(clicked.kind).toBe(kind);
  },
);

test('it gives no picture while a page of a denied site is in front', async () => {
  const ctx = await setupTest({ policy: denyHost('reef.example') });

  ctx.desktop.front = {
    kind: 'browser',
    tab: 't2',
    page: 1,
    address: 'https://REEF.example/',
    title: 'Reef',
  };

  const shot = await ctx.assistant.act('computer.screenshot', {});

  expect(shot).toMatchObject({
    kind: 'refused',
    refusal: { kind: 'site-denied', message: expect.stringContaining('you blocked reef.example') },
  });
});

test('it gives no picture of the screen while a page holds what nixie typed', async () => {
  const ctx = await setupTest({
    computer: {
      pageChecks: {
        findRequestRefusal: () => null,
        findTabRefusal: () => null,
        findPictureRefusal: () => 'the tab holds a sealed secret',
      },
    },
  });

  const shot = await ctx.assistant.act('computer.screenshot', {});

  expect(shot).toMatchObject({ kind: 'refused', refusal: { kind: 'page-held' } });
  expect(ctx.desktop.asked.map((ask) => ask.kind)).toStrictEqual(['open']);
});

test('it says that you watch while your live view is open', async () => {
  const ctx = await setupTest();

  await ctx.openPage();

  const shot = await ctx.shoot();

  expect(shot.isWatched).toBeTrue();
});

test('it presses the button that the assistant names', async () => {
  const ctx = await setupTest();
  const view = await ctx.shoot();

  await ctx.assistant.act('computer.screen-click', {
    viewID: view.viewID,
    x: 1279,
    y: 799,
    button: 'right',
  });

  expect(ctx.desktop.asked.at(-1)).toMatchObject({ x: 1279, y: 799, button: 'right' });
});

test.each([
  ['computer.screen-click', { x: 1280, y: 400 }],
  ['computer.screen-click', { x: 640, y: 800 }],
  ['computer.screen-click', { x: -1, y: 400 }],
  ['computer.screen-click', { x: 640, y: 400, button: 'middle' }],
  ['computer.screen-scroll', { x: 640, y: 400, by: 51 }],
  ['computer.screen-scroll', { x: 640, y: 400, by: 0 }],
])('it refuses %s with %p, which the screen or the wheel does not take', async (name, input) => {
  const ctx = await setupTest();
  const view = await ctx.shoot();
  const acted = await ctx.assistant.actByName(name, { viewID: view.viewID, ...input });

  expect(acted.kind).toBe('invalid');
  expect(ctx.desktop.asked.at(-1)?.kind).toBe('screen');
});

test('it scrolls without asking', async () => {
  const ctx = await setupTest({ policy: askToChange });
  const view = await ctx.shoot();

  const scrolled = await ctx.assistant.act('computer.screen-scroll', {
    viewID: view.viewID,
    x: 640,
    y: 400,
    by: -3,
  });

  expect(scrolled.kind).toBe('done');
  expect(ctx.desktop.asked.at(-1)).toMatchObject({ kind: 'screen-scroll', by: -3 });
});

test('it names the tool for an address when a click would reach the address bar', async () => {
  const ctx = await setupTest();
  const view = await ctx.shoot();

  ctx.desktop.reply = () => ({
    kind: 'stopped',
    reason: 'address-bar',
    mayHaveActed: false,
    front: null,
  });

  const clicked = await ctx.assistant.act('computer.screen-click', {
    viewID: view.viewID,
    x: 300,
    y: 20,
  });

  expect(clicked).toMatchObject({
    kind: 'refused',
    refusal: {
      kind: 'use-browser-open',
      message: expect.stringContaining('computer_browser_open'),
    },
  });
});

test('it says that a click happened, with no picture, once a page holds what nixie typed', async () => {
  const held: { reason: string | null } = { reason: null };

  const ctx = await setupTest({
    computer: {
      pageChecks: {
        findRequestRefusal: () => null,
        findTabRefusal: () => null,
        findPictureRefusal: () => held.reason,
      },
    },
  });

  const view = await ctx.shoot();

  held.reason = 'the tab holds a password';

  const clicked = await ctx.assistant.act('computer.screen-click', {
    viewID: view.viewID,
    x: 1,
    y: 1,
  });

  expect(clicked).toMatchObject({ kind: 'done', value: { front: { tabID: 't1' } } });
  expect(clicked).not.toHaveProperty('value.picture');
});

test.each([
  ['a window of another program', { kind: 'other', window: '0x5', title: 'Save file' }],
  [
    'a page that is no web page',
    { kind: 'browser', tab: 't1', page: 1, address: 'chrome://settings/', title: 'Settings' },
  ],
] as const)('it names no site for a click on %s', async (_case, front) => {
  const places: unknown[] = [];

  const ctx = await setupTest({
    policy: (_wired, input) => {
      places.push(input.impact.destinations);

      return Promise.resolve({ kind: 'allow', reason: { text: 'allowed', credits: [] } });
    },
  });

  ctx.desktop.front = front;

  const view = await ctx.shoot();

  await ctx.assistant.act('computer.screen-click', { viewID: view.viewID, x: 1, y: 1 });

  expect(places.at(-1)).toStrictEqual([]);
});

test('it reads a tab that only the screen showed', async () => {
  const ctx = await setupTest();

  const tab = ctx.desktop.tabs.get('t1');

  invariant(tab !== undefined, 'the page is open');

  ctx.desktop.tabs.set('t7', { ...tab, tab: 't7', values: new Map() });

  await ctx.shoot();

  const read = await ctx.assistant.act('computer.browser-read', { tabID: 't7' });

  expect(read).toMatchObject({ kind: 'done', value: { tabID: 't7' } });
});
