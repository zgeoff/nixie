import { expect, test } from 'bun:test';
import { startComputerHost } from '../test-utils/start-computer-host.ts';

async function setupTest() {
  const host = await startComputerHost();

  host.desktop.web.set('https://tide.example/', { title: 'Tides' });

  const open = () => host.assistant.act('computer.browser-open', { url: 'https://tide.example/' });

  const clear = (...origins: string[]) =>
    host.host.writePorts((wired) => host.computer.clearSite(wired, origins));

  return { ...host, open, clear };
}

test('it takes a noted site out of the browser at once, and only once', async () => {
  const ctx = await setupTest();

  await ctx.open();
  await ctx.clear('https://tide.example', 'https://reef.example');
  await ctx.runWorker('computer.clear-sites');
  await ctx.runWorker('computer.clear-sites');

  expect(ctx.desktop.asked.slice(1)).toStrictEqual([
    { kind: 'clear-sites', origins: ['https://tide.example', 'https://reef.example'] },
  ]);
});

test('it leaves a site to the next opening when nothing may open the desktop yet', async () => {
  const ctx = await setupTest();

  await ctx.clear('https://tide.example');
  await ctx.runWorker('computer.clear-sites');

  const before = ctx.desktop.asked.length;

  await ctx.open();

  expect([before, ctx.desktop.asked.map((ask) => ask.kind)]).toStrictEqual([
    0,
    ['clear-sites', 'open'],
  ]);
});

test('it keeps a site noted until the browser is clear of it', async () => {
  const ctx = await setupTest();

  await ctx.open();
  await ctx.clear('https://tide.example');

  ctx.desktop.reply = (ask) =>
    ask.kind === 'clear-sites'
      ? { kind: 'stopped', reason: 'failed', mayHaveActed: false, page: null, front: null }
      : null;

  const opened = await ctx.open();

  ctx.desktop.reply = () => null;

  await ctx.open();

  expect(opened).toMatchObject({ kind: 'sent', outcome: { kind: 'failed' } });

  expect(ctx.desktop.asked.map((ask) => ask.kind)).toStrictEqual([
    'open',
    'clear-sites',
    'clear-sites',
    'open',
  ]);
});
