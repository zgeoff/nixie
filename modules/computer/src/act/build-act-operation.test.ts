import { expect, test } from 'bun:test';
import { waitForQuiet } from '@heynixie/kernel/test-utils';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { buildControl } from '../test-utils/build-control.ts';
import { denyHost } from '../test-utils/deny-host.ts';
import type { ComputerHostOptions } from '../test-utils/start-computer-host.ts';
import { startComputerHost } from '../test-utils/start-computer-host.ts';

// A page with a control is open in tab t1, a file is on the disk, and the screen is pictured.
async function setupTest(options: ComputerHostOptions = {}) {
  const host = await startComputerHost(options);

  host.desktop.web.set('https://tide.example/', { title: 'Tides', controls: [buildControl()] });
  host.desktop.files.set('notes.md', new TextEncoder().encode('high at six'));

  const opened = await host.assistant.act('computer.browser-open', {
    url: 'https://tide.example/',
  });

  const shot = await host.assistant.act('computer.screenshot', {});

  invariant(opened.kind === 'done' && shot.kind === 'done', 'the page and the screen are saved');

  const page = { viewID: opened.value.viewID };
  const screen = { viewID: shot.value.viewID };

  // An input for each act that these tests ask for.
  const inputs = {
    'computer.browser-open': { url: 'https://tide.example/' },
    'computer.browser-navigate': { tabID: 't1', url: 'https://tide.example/' },
    'computer.browser-reload': { tabID: 't1' },
    'computer.browser-read': { tabID: 't1' },
    'computer.browser-screenshot': { tabID: 't1' },
    'computer.browser-scroll': { tabID: 't1', to: 'down' },
    'computer.browser-close': { tabID: 't1' },
    'computer.browser-download': { ...page, control: 'E1' },
    'computer.browser-click': { ...page, control: 'E1' },
    'computer.browser-fill': { ...page, control: 'E1', value: 'neap' },
    'computer.screenshot': {},
    'computer.screen-click': { ...screen, x: 640, y: 400 },
    'computer.screen-type': { ...screen, text: 'neap' },
    'computer.screen-scroll': { ...screen, x: 640, y: 400, by: 3 },
    'computer.run': { command: 'ls' },
    'computer.read-file': { path: 'notes.md' },
    'computer.write-file': { path: 'notes.md', text: 'low at noon' },
    'computer.export-file': { path: 'notes.md' },
  };

  const before = host.desktop.asked.length;

  return {
    ...host,
    inputs,

    // What the desktop was asked for since the test began.
    listAsked: () => host.desktop.asked.slice(before).map((ask) => ask.kind),
  };
}

test.each([
  'computer.browser-open',
  'computer.browser-navigate',
  'computer.browser-read',
  'computer.browser-screenshot',
  'computer.browser-scroll',
  'computer.browser-close',
  'computer.browser-download',
  'computer.browser-click',
  'computer.browser-fill',
  'computer.screenshot',
  'computer.screen-click',
  'computer.run',
  'computer.read-file',
  'computer.write-file',
  'computer.export-file',
] as const)(
  'it refuses %s after one try while the computer moves to a new disk, and says so',
  async (operation) => {
    const ctx = await setupTest();

    // The old desktop never ends, so the move never does either.
    ctx.desktop.reply = (ask) => (ask.kind === 'end' ? new Promise(() => {}) : null);

    const next = await ctx.restartComputer({ image: 'computer:2' });

    await next.runWorker('sandboxes.clean-up');

    void next.runWorker('sandboxes.carry-over.computer.desktop');

    await waitFor(() => {
      expect(ctx.listAsked()).toStrictEqual(['end']);
    });

    const acted = await next.assistant.actByName(operation, ctx.inputs[operation]);

    expect(acted).toMatchObject({
      kind: 'sent',
      outcome: {
        kind: 'failed',
        reason: expect.stringContaining(
          'the computer is moving to a new disk and cannot be used yet; try again in a few minutes',
        ),
      },
    });

    expect(ctx.listAsked()).toStrictEqual(['end']);
  },
);

test.each([
  'computer.browser-open',
  'computer.browser-navigate',
  'computer.browser-reload',
  'computer.browser-scroll',
  'computer.browser-close',
  'computer.browser-download',
  'computer.screen-scroll',
  'computer.write-file',
  'computer.export-file',
] as const)('it refuses %s at once while you hold the computer', async (operation) => {
  const ctx = await setupTest();
  const page = await ctx.openPage();

  await ctx.user.act('computer.take-over', { connectionID: page.connectionID });

  const acted = await ctx.assistant.actByName(operation, ctx.inputs[operation]);

  expect(acted).toMatchObject({ kind: 'refused', refusal: { kind: 'taken-over' } });
  expect(ctx.listAsked()).toStrictEqual(['take-over']);
});

test.each([
  ['computer.browser-read', 'read'],
  ['computer.browser-screenshot', 'read'],
  ['computer.screenshot', 'screen'],
  ['computer.read-file', 'read-file'],
] as const)('it runs %s while you hold the computer', async (operation, asked) => {
  const ctx = await setupTest();
  const page = await ctx.openPage();

  await ctx.user.act('computer.take-over', { connectionID: page.connectionID });

  const acted = await ctx.assistant.actByName(operation, ctx.inputs[operation]);

  expect(acted.kind).toBe('done');
  expect(ctx.listAsked()).toStrictEqual(['take-over', asked]);
});

test.each([
  ['computer.browser-click', 'click'],
  ['computer.browser-fill', 'fill'],
  ['computer.screen-click', 'screen-click'],
  ['computer.screen-type', 'screen-type'],
] as const)('it holds %s back until you hand the computer back', async (operation, asked) => {
  const ctx = await setupTest();
  const page = await ctx.openPage();

  await ctx.user.act('computer.take-over', { connectionID: page.connectionID });

  void ctx.assistant.actByName(operation, ctx.inputs[operation]);

  await waitForQuiet();

  const during = ctx.listAsked();

  await ctx.user.act('computer.hand-back', { connectionID: page.connectionID });

  await waitFor(() => {
    expect(ctx.listAsked()).toStrictEqual(['take-over', 'hand-back', asked]);
  });

  expect(during).toStrictEqual(['take-over']);
});

test.each([
  'computer.browser-navigate',
  'computer.browser-reload',
  'computer.browser-scroll',
  'computer.browser-download',
  'computer.browser-click',
  'computer.browser-fill',
  'computer.screen-click',
  'computer.screen-type',
  'computer.screen-scroll',
] as const)('it refuses %s while a page holds what nixie typed', async (operation) => {
  const ctx = await setupTest({
    computer: {
      pageChecks: {
        findRequestRefusal: () => null,
        findTabRefusal: () => 'The page holds a card.',
        findPictureRefusal: () => null,
      },
    },
  });

  const acted = await ctx.assistant.actByName(operation, ctx.inputs[operation]);

  expect(acted).toMatchObject({ kind: 'refused', refusal: { kind: 'page-held' } });
  expect(ctx.listAsked()).toBeEmpty();
});

test.each([
  'computer.browser-reload',
  'computer.browser-read',
  'computer.browser-screenshot',
  'computer.browser-scroll',
  'computer.browser-download',
  'computer.browser-click',
  'computer.browser-fill',
  'computer.screenshot',
  'computer.screen-click',
  'computer.screen-type',
  'computer.screen-scroll',
] as const)(
  'it gives nothing back from %s once the tab is on a site that a rule denies',
  async (operation) => {
    const ctx = await setupTest({ policy: denyHost('reef.example') });

    ctx.desktop.web.set('https://reef.example/', {
      text: 'kept from the assistant',
      controls: [buildControl()],
    });

    const tab = ctx.desktop.tabs.get('t1');

    invariant(tab !== undefined, 'the page is open');

    tab.address = 'https://reef.example/';

    const acted = await ctx.assistant.actByName(operation, ctx.inputs[operation]);

    expect(acted).toMatchObject({ kind: 'refused', refusal: { kind: 'site-denied' } });
    expect(JSON.stringify(acted)).not.toContain('kept from');
  },
);

test('it opens a page again once you handed the computer back', async () => {
  const ctx = await setupTest();
  const page = await ctx.openPage();

  await ctx.user.act('computer.take-over', { connectionID: page.connectionID });
  await ctx.user.act('computer.hand-back', { connectionID: page.connectionID });

  const opened = await ctx.assistant.act('computer.browser-open', {
    url: 'https://tide.example/',
  });

  expect(opened).toMatchObject({ kind: 'done', value: { tabID: 't2' } });
});
