import { expect, test } from 'bun:test';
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

test('it reads a tab that only the screen showed', async () => {
  const ctx = await setupTest();

  const tab = ctx.desktop.tabs.get('t1');

  invariant(tab !== undefined, 'the page is open');

  ctx.desktop.tabs.set('t7', { ...tab, tab: 't7', values: new Map() });

  await ctx.shoot();

  const read = await ctx.assistant.act('computer.browser-read', { tabID: 't7' });

  expect(read).toMatchObject({ kind: 'done', value: { tabID: 't7' } });
});
